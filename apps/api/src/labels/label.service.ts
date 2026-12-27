import {
  labelTarget,
  mayReadHistory,
  canManageCatalog,
  ok,
  err,
  renderDeviceLabel,
} from "@infralink/domain";
import type { Result } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { LabelRepository } from "./label.repository.ts";
import type { LabelRow } from "./label.repository.ts";
import type { PublishLabel } from "./label.schemas.ts";

export type LabelError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "STALE_PREVIEW"
  | "VERSION_CONFLICT"
  | "INCOMPLETE";
function view(
  { id, familyId, version, createdAt, definition }: LabelRow,
  approvedBy: string | null = null,
) {
  return { id, familyId, version, approvedAt: createdAt.toISOString(), approvedBy, definition };
}
type LabelEdition = { version: number; familyId?: string };
type Published = ReturnType<typeof view>;
@Injectable()
export class LabelService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly devices: FieldDeviceService,
    private readonly labels: LabelRepository,
  ) {}
  list(ctx: TenantContext, controllerId: string) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const access = await this.devices.controllerAccess(tx, ctx, controllerId);
      if (!access.ok) {
        return err("NOT_FOUND" as const);
      }
      const project = await this.labels.openProject(tx, access.value.controller.controlCabinetId);
      const rows = await this.labels.list(tx, controllerId, project?.id);
      return ok({
        profiles: rows.map((row) =>
          view(
            row,
            mayReadHistory(access.value.role) ? (row.actor ?? "Ehemaliges Mitglied") : null,
          ),
        ),
        projectId: project?.id ?? null,
        projectName: project?.name ?? null,
      });
    });
  }
  publish(
    ctx: TenantContext,
    controllerId: string,
    body: PublishLabel,
  ): Promise<Result<Published, LabelError>> {
    return inTenantResult<Published, LabelError>(this.db.db, ctx.tenantId, async (tx) => {
      if (!canManageCatalog(ctx.member)) {
        return err("FORBIDDEN");
      }
      const { definition, preview, projectId, previousId } = body;
      if (!(await this.labels.holdDevice(tx, preview.deviceId, controllerId))) {
        return err("NOT_FOUND");
      }
      const access = await this.devices.controllerAccess(tx, ctx, controllerId);
      if (!access.ok) {
        return err("NOT_FOUND");
      }
      const { controller, deviceRows, deviceNames } = access.value;
      const cabinetId = controller.controlCabinetId;
      const project = await this.labels.openProject(tx, cabinetId, true);
      const target = labelTarget(definition.scope, controllerId, projectId, project?.id ?? null);
      if (!target) {
        return err("STALE_PREVIEW");
      }
      const device = deviceRows.find((r) => r.id === preview.deviceId);
      const name = deviceNames.get(preview.deviceId);
      if (!device || !name || device.version !== preview.version) {
        return err("STALE_PREVIEW");
      }
      const rendered = renderDeviceLabel({ ...device, name }, definition.parts);
      if (!rendered.text.trim() || rendered.missing.length) {
        return err("INCOMPLETE");
      }
      if (rendered.text !== preview.text) {
        return err("STALE_PREVIEW");
      }
      let next: LabelEdition = { version: 1 };
      if (previousId) {
        const rows = await this.labels.list(tx, controllerId, project?.id);
        const old = rows.find((p) => p.id === previousId);
        if (
          !old ||
          old.definition.scope !== definition.scope ||
          old.definition.name !== definition.name ||
          old.definition.purpose !== definition.purpose
        ) {
          return err("NOT_FOUND");
        }
        if (rows.some((r) => r.familyId === old.familyId && r.version > old.version)) {
          return err("VERSION_CONFLICT");
        }
        next = { familyId: old.familyId, version: old.version + 1 };
      }
      const row = await this.labels.publish(tx, ctx, cabinetId, {
        ...next,
        definition,
        ...target,
      });
      return row.ok ? ok(view(row.value)) : err("VERSION_CONFLICT");
    });
  }
}
