import { createHash } from "node:crypto";
import type { IoModule, IoNeed, Result, Role, ControllerStatus } from "@infralink/domain";
import {
  canEdit,
  err,
  expiredAssignments,
  hardwareBalance,
  mayReadHistory,
  ok,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { HardwareRepository } from "./hardware.repository.ts";
import type { SaveHardware } from "./hardware.schemas.ts";

export type HardwareError = "NOT_FOUND" | "FORBIDDEN" | "VERSION_CONFLICT" | "INVALID_WIRING";
function sourceKey(needs: ReadonlyArray<IoNeed>, expired: ReadonlyArray<string> = []) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        expired,
        needs.map(({ id, name, description, counts: c }) => [
          id,
          name,
          description,
          c.DO,
          c.AO,
          c.DI,
          c.AI,
        ]),
      ]),
    )
    .digest("hex");
}
function editable(role: Role, status: ControllerStatus) {
  return canEdit(role, status, "structure") || canEdit(role, status, "execution-data");
}
type HardwareView = {
  version: number;
  sourceKey: string;
  modules: ReadonlyArray<IoModule>;
  needs: ReadonlyArray<IoNeed>;
  canEdit: boolean;
  canReadHistory: boolean;
  expiredPoints: Array<string>;
  previousNames: Record<string, string>;
};
@Injectable()
export class HardwareService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly devices: FieldDeviceService,
    private readonly controllers: ControllerRepository,
    private readonly plans: HardwareRepository,
  ) {}
  read(
    ctx: TenantContext,
    id: string,
    version?: number,
  ): Promise<Result<HardwareView, HardwareError>> {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok) {
        return err("NOT_FOUND" as const);
      }
      const { role, controller } = access.value;
      if (version !== undefined && !mayReadHistory(role)) {
        return err("FORBIDDEN" as const);
      }
      const row = await this.plans.read(tx, ctx.tenantId, id, version);
      if (version !== undefined && !row) {
        return err("NOT_FOUND" as const);
      }
      const needs =
        version === undefined ? await this.plans.needs(tx, ctx.tenantId, id) : (row?.needs ?? []);
      const expiredPoints =
        row && version === undefined
          ? expiredAssignments(
              row.modules,
              await this.plans.reductions(tx, ctx.tenantId, id, row.version),
            )
          : [];
      const assigned = new Set(
        row?.modules.flatMap((m) =>
          m.channels.flatMap((c) => (c.target ? [c.target.objectId] : [])),
        ),
      );
      const current = new Set(needs.map((n) => n.id));
      const previousNames = Object.fromEntries(
        (row?.needs ?? [])
          .filter((n) => mayReadHistory(role) && assigned.has(n.id) && !current.has(n.id))
          .map((n) => [n.id, n.name]),
      );
      return ok({
        version: row?.version ?? 0,
        sourceKey: sourceKey(needs, expiredPoints),
        expiredPoints,
        modules: row?.modules ?? [],
        needs,
        canEdit: version === undefined && editable(role, controller.status),
        canReadHistory: mayReadHistory(role),
        previousNames,
      });
    });
  }
  history(ctx: TenantContext, id: string) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok) {
        return err("NOT_FOUND" as const);
      }
      if (!mayReadHistory(access.value.role)) {
        return err("FORBIDDEN" as const);
      }
      return ok(
        (await this.plans.history(tx, ctx.tenantId, id)).map((row) => ({
          ...row,
          at: row.at.toISOString(),
        })),
      );
    });
  }
  save(ctx: TenantContext, id: string, body: SaveHardware) {
    return inTenantResult<HardwareView, HardwareError>(this.db.db, ctx.tenantId, async (tx) => {
      // Die Geräteschreibwege halten FOR SHARE, die Statusübergänge FOR UPDATE.
      if (!(await this.controllers.findLocked(tx, id, ctx.tenantId, "update"))) {
        return err("NOT_FOUND");
      }
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok) {
        return err("NOT_FOUND");
      }
      const { controller, role } = access.value;
      if (!editable(role, controller.status)) {
        return err("FORBIDDEN");
      }
      const current = await this.plans.read(tx, ctx.tenantId, id);
      const needs = await this.plans.needs(tx, ctx.tenantId, id);
      const expired = current
        ? expiredAssignments(
            current.modules,
            await this.plans.reductions(tx, ctx.tenantId, id, current.version),
          )
        : [];
      if (
        (current?.version ?? 0) !== body.version ||
        body.sourceKey !== sourceKey(needs, expired)
      ) {
        return err("VERSION_CONFLICT");
      }
      if (hardwareBalance(needs, body.modules, expired).errors.length) {
        return err("INVALID_WIRING");
      }
      const version = body.version + 1;
      const saved = await this.plans.append(tx, ctx, controller.controlCabinetId, {
        controllerId: id,
        version,
        modules: body.modules,
        needs,
      });
      if (!saved) {
        return err("VERSION_CONFLICT");
      }
      return ok({
        version,
        modules: body.modules,
        sourceKey: sourceKey(needs),
        expiredPoints: [],
        canReadHistory: mayReadHistory(role),
        canEdit: true,
        needs,
        previousNames: {},
      });
    });
  }
}
