import { createHash } from "node:crypto";
import {
  controllerGaDevice,
  edeDelivery,
  edeRights,
  EDE_PROPOSAL,
  err,
  isCurrentInstance,
  ok,
} from "@infralink/domain";
import type { EdeError } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import type { TenantTx } from "../db/database.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import { edeArchive, swissDay } from "../exports/ede-archive.ts";
import { ReviewRepository } from "../review/review.repository.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { MemberRepository } from "../tenancy/member.repository.ts";
import { DeliveryRepository } from "./deliveries.repository.ts";
import type { DeliveryHeader } from "./deliveries.repository.ts";
import { InstanceRepository } from "./instances.repository.ts";
import { InstancesService } from "./instances.service.ts";

export type DeliveryError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "CORRUPT_ARCHIVE"
  | EdeError;
function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

@Injectable()
export class DeliveriesService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly access: InstancesService,
    private readonly data: DeliveryRepository,
    private readonly ledger: InstanceRepository,
    private readonly devices: FieldDeviceService,
    private readonly reviews: ReviewRepository,
    private readonly controllers: ControllerRepository,
    private readonly members: MemberRepository,
  ) {}

  private async source(tx: TenantTx, ctx: TenantContext, id: string) {
    const allowed = await this.access.readAccess(tx, ctx, id);
    if (!allowed.ok) {
      return allowed;
    }
    const { controller, role } = allowed.value;
    const rights = edeRights(role, controller.status);
    const { objects, proofs, history } = await this.ledger.book(tx, ctx.tenantId, id);
    const revision = await this.reviews.latestRevision(tx, ctx.tenantId, id);
    const book = {
      objects,
      proofs,
      controller: controllerGaDevice(controller.letter),
      deviceInstance: controller.deviceInstance,
    };
    return ok({ rights, book, revision, history, version: controller.version });
  }

  async overview(ctx: TenantContext, id: string) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const result = await this.source(tx, ctx, id);
      if (!result.ok) {
        return result;
      }
      const { rights, book, revision } = result.value;
      const { controller, objects, deviceInstance, proofs } = book;
      const confirmed = objects.filter((row) =>
        isCurrentInstance(row, deviceInstance, proofs.get(row.id)),
      ).length;
      return ok({
        controller,
        deviceInstance,
        format: EDE_PROPOSAL,
        canPrepare: rights.prepare,
        canRelease: rights.release,
        total: objects.length,
        confirmed,
        revision,
        deliveries: await this.data.list(tx, ctx.tenantId, id),
      });
    });
  }

  async details(ctx: TenantContext, id: string, version: number, offset: number, limit: number) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const allowed = await this.access.readAccess(tx, ctx, id);
      if (!allowed.ok) {
        return allowed;
      }
      const entry = await this.data.details(tx, ctx.tenantId, id, version, offset, limit);
      return entry ? ok(entry) : err("NOT_FOUND" as const);
    });
  }

  async file(ctx: TenantContext, id: string, version: number) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const allowed = await this.access.readAccess(tx, ctx, id);
      if (!allowed.ok) {
        return allowed;
      }
      const entry = await this.data.file(tx, ctx.tenantId, id, version);
      if (!entry) {
        return err("NOT_FOUND" as const);
      }
      if (sha256(entry.archive) !== entry.checksum) {
        return err("CORRUPT_ARCHIVE" as const);
      }
      return ok({
        content: entry.archive,
        name: "EDE_" + entry.manifest.controller + "_Stand_" + version + ".zip",
      });
    });
  }

  /** Ein konsistenter Lesestand, einschliesslich verknüpfter MS/TP-Blätter und Quellbelege. */
  private async capture(ctx: TenantContext, id: string) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const source = await this.source(tx, ctx, id);
      if (!source.ok) {
        return source;
      }
      const { rights, book, history, revision, version } = source.value;
      if (!rights.prepare) {
        return err("FORBIDDEN" as const);
      }
      const model = await this.devices.exportModel(tx, ctx, id);
      if (!model.ok) {
        return err("NOT_FOUND" as const);
      }
      const { sheets } = model.value;
      const sps = sheets[0];
      if (!sps) {
        return err("NOT_FOUND" as const);
      }
      const result = edeDelivery(
        {
          gaDevice: sps.gaDevice,
          deviceInstance: sps.deviceInstance,
          day: swissDay(new Date()),
          objects: sheets.flatMap((s) =>
            s.plants.flatMap((p) => p.devices.flatMap((d) => d.objects)),
          ),
        },
        book,
      );
      if (!result.ok) {
        return result;
      }
      const { assignments, files, format } = result.value;
      const used = new Set(assignments.map((a) => a.importVersion));
      const sources = history
        .filter((s) => used.has(s.version))
        .map(({ version: importVersion, kind, revision: origin, checksum }) => ({
          version: importVersion,
          kind,
          revision: origin,
          checksum,
        }));
      const manifest = {
        controller: book.controller,
        deviceInstance: book.deviceInstance,
        format,
        revision,
        sources,
        count: assignments.length,
        files: Object.entries(files).map(([name, content]) => {
          const bytes = Buffer.from(content);
          return { name, checksum: sha256(bytes), bytes: bytes.length };
        }),
      };
      return ok({ manifest, files, assignments, version });
    });
  }

  private async writer(
    tx: TenantTx,
    ctx: TenantContext,
    id: string,
    action: keyof ReturnType<typeof edeRights>,
  ) {
    const current = await this.controllers.findLocked(tx, id, ctx.tenantId, "update");
    if (!current) {
      return err("NOT_FOUND" as const);
    }
    const allowed = await this.access.readAccess(tx, ctx, id);
    if (!allowed.ok) {
      return allowed;
    }
    const author = await this.members.displayName(tx, ctx);
    if (author === undefined || !edeRights(allowed.value.role, current.status)[action]) {
      return err("FORBIDDEN" as const);
    }
    return ok({ author, version: current.version });
  }

  async prepare(ctx: TenantContext, id: string, previous: number) {
    const frozen = await this.capture(ctx, id);
    if (!frozen.ok) {
      return frozen;
    }
    const { files, version, manifest, assignments } = frozen.value;
    const archive = edeArchive(files);
    const packet = { manifest, assignments, archive, checksum: sha256(archive) };
    return inTenantResult<DeliveryHeader, DeliveryError>(this.db.db, ctx.tenantId, async (tx) => {
      const writer = await this.writer(tx, ctx, id, "prepare");
      if (!writer.ok) {
        return writer;
      }
      if (writer.value.version !== version) {
        return err("VERSION_CONFLICT");
      }
      const entry = await this.data.prepare(tx, ctx, id, writer.value.author, previous + 1, packet);
      return entry ? ok(entry) : err("VERSION_CONFLICT");
    });
  }

  /** Freigabe exakt der vorgelegten Bytes, ohne erneute Erzeugung aus dem Arbeitsstand. */
  async approve(ctx: TenantContext, id: string, version: number, checksum: string) {
    return inTenantResult<DeliveryHeader, DeliveryError>(this.db.db, ctx.tenantId, async (tx) => {
      const writer = await this.writer(tx, ctx, id, "release");
      if (!writer.ok) {
        return writer;
      }
      const original = await this.data.get(tx, ctx.tenantId, id, version);
      if (!original) {
        return err("NOT_FOUND");
      }
      if (original.approval || original.checksum !== checksum) {
        return err("VERSION_CONFLICT");
      }
      const packet = await this.data.file(tx, ctx.tenantId, id, version);
      if (!packet || sha256(packet.archive) !== checksum) {
        return err("CORRUPT_ARCHIVE");
      }
      const approval = await this.data.approve(tx, ctx, id, writer.value.author, version, checksum);
      return approval ? ok({ ...original, approval }) : err("VERSION_CONFLICT");
    });
  }
}
