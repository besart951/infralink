import {
  canEdit,
  hasNewerBlock,
  canManageCatalog,
  mayReadHistory,
  err,
  ok,
  validateFunction,
} from "@infralink/domain";
import type {
  ControllerStatus,
  FunctionDevice,
  FunctionBlock,
  Result,
  Role,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import { inTenantSnapshot, inTenantResult } from "../db/tenant-transactions.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import { EngineeringRepository } from "../structure/engineering.repository.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { FunctionBlockRepository } from "./function-block.repository.ts";
import { FunctionsRepository } from "./functions.repository.ts";
import type { FunctionReport } from "./functions.repository.ts";
import type { PublishBlock, SaveReport } from "./functions.schemas.ts";

export type FunctionsError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "INVALID_REPORT"
  | "STALE_TARGET";
function editable(role: Role, status: ControllerStatus) {
  return canEdit(role, status, "structure") || canEdit(role, status, "execution-data");
}
@Injectable()
export class FunctionsService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly data: FunctionsRepository,
    private readonly library: FunctionBlockRepository,
    private readonly devices: FieldDeviceService,
    private readonly controllers: ControllerRepository,
    private readonly engineering: EngineeringRepository,
  ) {}
  private async targets(
    tx: TenantTx,
    tenantId: string,
    id: string,
    devices: ReadonlyArray<{ id: string; version: number }>,
    names: ReadonlyMap<string, string>,
  ) {
    const result = new Map<string, FunctionDevice>();
    for (const d of devices) {
      const name = names.get(d.id);
      if (name) {
        result.set(d.id, { id: d.id, name, version: d.version, points: [] });
      }
    }
    for (const { deviceId, ...point } of await this.data.points(tx, tenantId, id)) {
      result.get(deviceId)?.points.push(point);
    }
    return [...result.values()].sort((a, b) => a.name.localeCompare(b.name, "de-CH"));
  }
  list(ctx: TenantContext, id: string) {
    const { tenantId } = ctx;
    return inTenantSnapshot(this.db.db, tenantId, async (tx) => {
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok) {
        return err("NOT_FOUND" as const);
      }
      const { controller, role, deviceRows, deviceNames } = access.value;
      const project = await this.engineering.project(tx, tenantId, controller);
      const key = project ? { tenantId, controllerId: id, projectId: project.id } : null;
      const canEdit = Boolean(key) && editable(role, controller.status);
      return ok({
        project: project ? { id: project.id, name: project.name } : null,
        canEdit,
        canPublish: canManageCatalog(ctx.member),
        blocks: await this.library.blocks(tx, tenantId, mayReadHistory(role)),
        devices: project ? await this.targets(tx, tenantId, id, deviceRows, deviceNames) : [],
        report: key ? await this.data.report(tx, key) : null,
        history: key && mayReadHistory(role) ? await this.data.history(tx, key) : [],
      });
    });
  }
  history(
    ctx: TenantContext,
    id: string,
    version: number,
  ): Promise<Result<FunctionReport, FunctionsError>> {
    const { tenantId } = ctx;
    return inTenantSnapshot(this.db.db, tenantId, async (tx) => {
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok) {
        return err("NOT_FOUND" as const);
      }
      if (!mayReadHistory(access.value.role)) {
        return err("FORBIDDEN" as const);
      }
      const project = await this.engineering.project(tx, tenantId, access.value.controller);
      const report = project
        ? await this.data.report(tx, { tenantId, controllerId: id, projectId: project.id }, version)
        : null;
      return report ? ok(report) : err("NOT_FOUND" as const);
    });
  }
  publish(ctx: TenantContext, id: string, input: PublishBlock) {
    return inTenantResult<FunctionBlock, FunctionsError>(this.db.db, ctx.tenantId, async (tx) => {
      if (!canManageCatalog(ctx.member)) {
        return err("FORBIDDEN");
      }
      if (!(await this.devices.controllerAccess(tx, ctx, id)).ok) {
        return err("NOT_FOUND");
      }
      const { previousId, definition } = input;
      const blocks = previousId ? await this.library.blocks(tx, ctx.tenantId) : [];
      const old = blocks.find((b) => b.id === previousId);
      if (previousId && (!old || old.definition.name !== definition.name)) {
        return err("NOT_FOUND");
      }
      if (old && hasNewerBlock(blocks, old)) {
        return err("VERSION_CONFLICT");
      }
      const result = await this.library.publish(tx, ctx, definition, old);
      return result ? ok(result) : err("VERSION_CONFLICT");
    });
  }
  save(ctx: TenantContext, id: string, input: SaveReport) {
    const { tenantId } = ctx;
    return inTenantResult<FunctionReport, FunctionsError>(this.db.db, tenantId, async (tx) => {
      if (!(await this.controllers.findLocked(tx, id, tenantId, "update"))) {
        return err("NOT_FOUND");
      }
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok) {
        return err("NOT_FOUND");
      }
      const { controller, role, deviceNames, deviceRows } = access.value;
      if (!editable(role, controller.status)) {
        return err("FORBIDDEN");
      }
      const project = await this.engineering.project(tx, tenantId, controller, true);
      if (!project || project.id !== input.projectId) {
        return err("VERSION_CONFLICT");
      }
      const key = { tenantId, controllerId: id, projectId: project.id };
      const previous = await this.data.report(tx, key);
      if ((previous?.version ?? 0) !== input.version) {
        return err("VERSION_CONFLICT");
      }
      const errors = validateFunction(
        input.items,
        await this.library.blocks(tx, tenantId),
        await this.targets(tx, tenantId, id, deviceRows, deviceNames),
      );
      if (errors.includes("STALE_TARGET")) {
        return err("STALE_TARGET");
      }
      if (errors.length) {
        return err("INVALID_REPORT");
      }
      const result = await this.data.append(tx, key, ctx.userId, previous, {
        version: input.version + 1,
        items: input.items,
        controllerName: project.controllerName,
        projectName: project.name,
      });
      return result ? ok(result) : err("VERSION_CONFLICT");
    });
  }
}
