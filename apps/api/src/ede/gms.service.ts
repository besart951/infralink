import { createHash } from "node:crypto";
import { GMS_PAGE_SIZE, compareGms, edeRights, err, ok } from "@infralink/domain";
import type { GmsSnapshot } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import type { TenantTx } from "../db/database.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { MemberRepository } from "../tenancy/member.repository.ts";
import { InstancesService } from "./instances.service.ts";
import type { ComparisonDecision } from "./gms.schemas.ts";
import type { ComparisonScope, GmsReceipt } from "./gms.repository.ts";
import { GmsRepository } from "./gms.repository.ts";

type Capture = { readonly extract: GmsSnapshot; readonly checksum: string };
export type GmsError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "NOT_RELEASED"
  | "INVALID_SOURCE"
  | "INVALID_TARGET"
  | "DEVICE_MISMATCH"
  | "VERSION_CONFLICT";

@Injectable()
export class GmsService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly access: InstancesService,
    private readonly members: MemberRepository,
    private readonly data: GmsRepository,
    private readonly controllers: ControllerRepository,
  ) {}

  private async source(tx: TenantTx, ctx: TenantContext, scope: ComparisonScope) {
    const allowed = await this.access.readAccess(tx, ctx, scope.controllerId);
    if (!allowed.ok) {
      return allowed;
    }
    const { role, controller } = allowed.value;
    if (!edeRights(role, controller.status).release) {
      return err("FORBIDDEN" as const);
    }
    const delivery = await this.data.source(tx, scope);
    if (!delivery) {
      return err("NOT_FOUND" as const);
    }
    if (!delivery.approval) {
      return err("NOT_RELEASED" as const);
    }
    return ok(delivery);
  }

  async history(ctx: TenantContext, scope: ComparisonScope) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const source = await this.source(tx, ctx, scope);
      if (!source.ok) {
        return source;
      }
      return ok(await this.data.history(tx, scope));
    });
  }

  private async compare(
    tx: TenantTx,
    ctx: TenantContext,
    scope: ComparisonScope,
    capture: Capture,
  ) {
    const source = await this.source(tx, ctx, scope);
    if (!source.ok) {
      return source;
    }
    const { manifest, assignments, checksum } = source.value;
    const result = compareGms(
      {
        controller: manifest.controller,
        deviceInstance: manifest.deviceInstance,
        objects: assignments,
      },
      capture.extract,
    );
    if (!result.ok) {
      return result;
    }
    const version = (await this.data.latest(tx, scope)) + 1;
    const extractChecksum = capture.checksum;
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          ctx.tenantId,
          ctx.userId,
          scope.controllerId,
          scope.deliveryVersion,
          checksum,
          extractChecksum,
          version,
        ]),
      )
      .digest("hex");
    return ok({ ...result.value, checksum, extractChecksum, fingerprint, version });
  }

  async preview(ctx: TenantContext, scope: ComparisonScope, capture: Capture, offset: number) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const result = await this.compare(tx, ctx, scope, capture);
      if (!result.ok) {
        return result;
      }
      const { checksum, extractChecksum, fingerprint, summary, differences } = result.value;
      return ok({
        checksum,
        extractChecksum,
        fingerprint,
        summary,
        total: differences.length,
        offset,
        differences: differences.slice(offset, offset + GMS_PAGE_SIZE),
      });
    });
  }

  async record(
    ctx: TenantContext,
    scope: ComparisonScope,
    capture: Capture,
    choice: ComparisonDecision,
  ) {
    return inTenantResult<GmsReceipt, GmsError>(this.db.db, ctx.tenantId, async (tx) => {
      const result = await this.compare(tx, ctx, scope, capture);
      if (!result.ok) {
        return result;
      }
      const { version, checksum, extractChecksum, fingerprint, summary } = result.value;
      if (fingerprint !== choice.fingerprint) {
        return err("VERSION_CONFLICT");
      }
      const actor = await this.members.displayName(tx, ctx);
      if (!actor) {
        return err("FORBIDDEN");
      }
      // T-36 · Ein neuer Vergleich und die Bewertung derselben SPS müssen sich zeitlich ausschliessen.
      if (!(await this.controllers.findLocked(tx, scope.controllerId, ctx.tenantId, "update"))) {
        return err("NOT_FOUND");
      }
      // Pro Lieferung ist die nächste Nummer eindeutig. Der zweite parallele Versuch muss neu vergleichen.
      const saved = await this.data.record(tx, ctx, scope, {
        version,
        checksum,
        extractChecksum,
        summary,
        author: actor,
        mode: choice.mode,
        reference: choice.reference,
      });
      return saved ? ok(saved) : err("VERSION_CONFLICT");
    });
  }
}
