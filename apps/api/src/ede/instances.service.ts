import { createHash, randomUUID } from "node:crypto";
import {
  canEdit,
  chooseInstances,
  compareInstances,
  controllerGaDevice,
  err,
  isCurrentInstance,
  mayReadHistory,
  ok,
} from "@infralink/domain";
import type { InstanceExtract, Result } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import type { TenantTx } from "../db/database.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import type { ControllerAccess } from "../devices/field-device.service.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import { FieldDeviceRepository } from "../devices/field-device.repository.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { InstanceRepository, receipt } from "./instances.repository.ts";
import type { InstanceDecision, InstanceSource } from "./instances.schemas.ts";

export type InstanceError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "LOCKED"
  | "NO_MATCH"
  | "INVALID_CHOICE";
type Capture = {
  readonly source: InstanceSource;
  readonly extract: InstanceExtract;
  readonly checksum: string;
};
function mayPreview(access: ControllerAccess) {
  return (
    canEdit(access.role, access.controller.status, "structure") ||
    canEdit(access.role, access.controller.status, "execution-data")
  );
}

@Injectable()
export class InstancesService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly access: FieldDeviceService,
    private readonly devices: FieldDeviceRepository,
    private readonly data: InstanceRepository,
    private readonly controllers: ControllerRepository,
    private readonly locks: LockRepository,
  ) {}

  private async readAccess(tx: TenantTx, ctx: TenantContext, id: string) {
    const result = await this.access.controllerAccess(tx, ctx, id);
    if (!result.ok) {
      return err("NOT_FOUND" as const);
    }
    return mayReadHistory(result.value.role) ? ok(result.value) : err("FORBIDDEN" as const);
  }

  async summary(ctx: TenantContext, id: string) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const access = await this.readAccess(tx, ctx, id);
      if (!access.ok) {
        return access;
      }
      const { controller } = access.value;
      const { objects, proofs, history } = await this.data.book(tx, ctx.tenantId, id);
      return ok({
        controller: controllerGaDevice(controller.letter),
        deviceInstance: controller.deviceInstance,
        canEdit: canEdit(access.value.role, controller.status, "execution-data"),
        canPreview: mayPreview(access.value),
        total: objects.length,
        confirmed: objects.filter((o) =>
          isCurrentInstance(o, controller.deviceInstance, proofs.get(o.id)),
        ).length,
        history,
      });
    });
  }

  async history(ctx: TenantContext, id: string, version: number) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const access = await this.readAccess(tx, ctx, id);
      if (!access.ok) {
        return access;
      }
      const entry = await this.data.find(tx, ctx.tenantId, id, version);
      return entry
        ? ok({ ...receipt(entry), assignments: entry.assignments })
        : err("NOT_FOUND" as const);
    });
  }

  private async prepare(
    tx: TenantTx,
    ctx: TenantContext,
    id: string,
    capture: Capture,
    mode: "compare" | "apply",
  ) {
    const access = await this.readAccess(tx, ctx, id);
    if (!access.ok) {
      return access;
    }
    if (
      !mayPreview(access.value) ||
      (mode === "apply" &&
        !canEdit(access.value.role, access.value.controller.status, "execution-data"))
    ) {
      return err("FORBIDDEN" as const);
    }
    const { controller } = access.value;
    const { objects, proofs, version } = await this.data.book(tx, ctx.tenantId, id);
    const book = {
      scheme: access.value.scheme,
      controller: controllerGaDevice(controller.letter),
      deviceInstance: controller.deviceInstance,
      objects,
      proofs,
    };
    // An Datei, Quellstand, Konto und vollständige SPS-Auswahl binden. Ohne Zeitstempel reproduzierbar.
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          ctx.tenantId,
          ctx.userId,
          id,
          controller.version,
          controller.status,
          book.controller,
          book.deviceInstance,
          book.scheme,
          access.value.deviceRows
            .map(({ id, version }) => ({ id, version }))
            .sort((a, b) => a.id.localeCompare(b.id)),
          capture.checksum,
          capture.source,
          objects,
          version,
        ]),
      )
      .digest("hex");
    return ok({ book, version, fingerprint });
  }

  async preview(ctx: TenantContext, id: string, capture: Capture) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const ready = await this.prepare(tx, ctx, id, capture, "compare");
      if (!ready.ok) {
        return ready;
      }
      const { book, fingerprint } = ready.value;
      const { rows, missing } = compareInstances(book, capture.extract);
      return ok({
        controller: capture.extract.controller,
        deviceInstance: capture.extract.deviceInstance,
        fingerprint,
        checksum: capture.checksum,
        rows,
        missing: missing.map(({ objectName, type, instanceNumber }) => ({
          objectName,
          type,
          instanceNumber,
        })),
      });
    });
  }

  async apply(
    ctx: TenantContext,
    id: string,
    capture: Capture,
    decision: InstanceDecision,
  ): Promise<Result<{ version: number; count: number }, InstanceError>> {
    return inTenantResult<{ version: number; count: number }, InstanceError>(
      this.db.db,
      ctx.tenantId,
      async (tx) => {
        if (!(await this.controllers.findLocked(tx, id, ctx.tenantId, "update"))) {
          return err("NOT_FOUND");
        }
        const ready = await this.prepare(tx, ctx, id, capture, "apply");
        if (!ready.ok) {
          return ready;
        }
        const { book, fingerprint } = ready.value;
        if (fingerprint !== decision.fingerprint) {
          return err("VERSION_CONFLICT");
        }
        const picked = chooseInstances(book, capture.extract, decision.choice);
        if (!picked.ok) {
          return picked;
        }
        const assignments = picked.value;
        const current = new Map(book.objects.map((o) => [o.id, o]));
        const ids = new Set<string>();
        const changed = new Set<string>();
        for (const entry of assignments) {
          const obj = current.get(entry.objectId);
          if (!obj) {
            return err("VERSION_CONFLICT");
          }
          ids.add(obj.fieldDeviceId);
          if (entry.previous !== entry.instanceNumber) {
            changed.add(obj.fieldDeviceId);
          }
        }
        const connectionId = randomUUID();
        if (
          !(await this.locks.acquireBatch(
            tx,
            { connectionId, tenantId: ctx.tenantId, userId: ctx.userId },
            ids,
          ))
        ) {
          return err("LOCKED");
        }
        if (!(await this.data.updateNumbers(tx, ctx, id, assignments, current))) {
          return err("VERSION_CONFLICT");
        }
        await this.devices.touchDevices(tx, [...changed]);
        const version = ready.value.version + 1;
        const saved = await this.data.save(tx, ctx, id, {
          version,
          deviceInstance: book.deviceInstance,
          source: capture.source,
          checksum: capture.checksum,
          assignments,
        });
        if (!saved) {
          return err("FORBIDDEN");
        }
        await this.locks.release(tx, connectionId, undefined);
        return ok({ version, count: assignments.length });
      },
    );
  }
}
