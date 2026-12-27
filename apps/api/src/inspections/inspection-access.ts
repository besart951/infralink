import { canEdit, err, ok, mayReadHistory } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type { TenantTx } from "../db/database.ts";
import { HandoversRepository } from "../handovers/handovers.repository.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { EngineeringRepository } from "../structure/engineering.repository.ts";
import { InspectionsRepository } from "./inspections.repository.ts";

@Injectable()
export class InspectionAccess {
  constructor(
    private readonly controllers: ControllerRepository,
    private readonly engineering: EngineeringRepository,
    private readonly handovers: HandoversRepository,
    private readonly data: InspectionsRepository,
  ) {}
  /** Sperrfolge wie beim Statuswechsel. Historische Übergaben anderer Projekte bleiben bei der Bauherrschaft. */
  async context(tx: TenantTx, ctx: TenantContext, controllerId: string, write: boolean) {
    const { tenantId } = ctx;
    const controller = write
      ? await this.controllers.findLocked(tx, controllerId, tenantId, "update")
      : await this.controllers.find(tx, controllerId, tenantId);
    if (!controller) {
      return err("NOT_FOUND" as const);
    }
    const project = await this.engineering.project(tx, tenantId, controller, write);
    const key = { tenantId, controllerId, projectId: project?.id ?? null };
    const identity = await this.data.identity(tx, ctx, key.projectId, write);
    if (!identity?.role) {
      return err("NOT_FOUND" as const);
    }
    const { role, by } = identity;
    if (!mayReadHistory(role)) {
      return err("FORBIDDEN" as const);
    }
    const owner = ctx.member.companyType === "owner";
    const canPrepare =
      !!project &&
      (canEdit(role, controller.status, "structure") ||
        canEdit(role, controller.status, "execution-data"));
    const history = await this.handovers.history(tx, key, owner);
    return ok({ key, history, role, author: by, canPrepare, owner, controller });
  }
  async select(tx: TenantTx, ctx: TenantContext, id: string, handoverId: string, write: boolean) {
    const result = await this.context(tx, ctx, id, write);
    if (!result.ok) {
      return result;
    }
    const { key, owner, history, canPrepare, controller, author } = result.value;
    const source = history.find((h) => h.id === handoverId);
    if (!source) {
      return err("NOT_FOUND" as const);
    }
    const editable =
      key.projectId !== null && key.projectId === source.projectId && (owner || canPrepare);
    if (write && !editable) {
      return err("FORBIDDEN" as const);
    }
    const selected = { ...key, projectId: source.projectId };
    return ok({
      source,
      key: { ...selected, handoverId },
      editable,
      author,
      cabinetId: controller.controlCabinetId,
    });
  }
}
