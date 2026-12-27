import { createHash } from "node:crypto";
import {
  canEdit,
  siteIdentity,
  planQuestions,
  mayReadHistory,
  compareHandover,
  err,
  ok,
  expiredAssignments,
  handoverSheets,
} from "@infralink/domain";
import type { HandoverSheet, Result } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import type { TenantTx } from "../db/database.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import type { ControllerReview } from "../devices/field-device.service.ts";
import { FunctionsRepository } from "../functions/functions.repository.ts";
import { FunctionBlockRepository } from "../functions/function-block.repository.ts";
import { HardwareRepository } from "../hardware/hardware.repository.ts";
import { previousPositions } from "../schematics/schematic.schemas.ts";
import { SchematicRepository, planRevision } from "../schematics/schematic.repository.ts";
import { ControllerRepository, MstpRepository } from "../structure/controller.repository.ts";
import { EngineeringRepository } from "../structure/engineering.repository.ts";
import type { EngineeringScope } from "../structure/engineering.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { HandoversRepository } from "./handovers.repository.ts";
import type { HandoverArchive } from "./handovers.repository.ts";
import type { SaveHandover } from "./handovers.schemas.ts";

type Selection = {
  file: boolean;
  target: string | undefined;
  before: string | undefined;
  q: string;
  tab: string;
  offset: number;
};
function page(sheet: HandoverSheet, selection: Selection) {
  const { file, tab, offset, q } = selection;
  const count = sheet.rows.length;
  if (file) {
    return { ...sheet, offset: 0, matches: count, count };
  }
  if (sheet.name !== tab) {
    return { ...sheet, rows: [], offset: 0, matches: count, count };
  }
  const term = q.trim().toLocaleLowerCase("de-CH");
  const matches = term
    ? sheet.rows.filter((r) =>
        r.values.some((v) =>
          String(v ?? "Offen")
            .toLocaleLowerCase("de-CH")
            .includes(term),
        ),
      )
    : sheet.rows;
  const start = Math.min(offset, Math.max(0, (Math.ceil(matches.length / 40) - 1) * 40));
  return {
    ...sheet,
    count,
    matches: matches.length,
    offset: start,
    rows: matches.slice(start, start + 40),
  };
}
export type HandoverError = "NOT_FOUND" | "FORBIDDEN" | "VERSION_CONFLICT";
function editable({ role, controller }: ControllerReview) {
  return (
    canEdit(role, controller.status, "structure") ||
    canEdit(role, controller.status, "execution-data")
  );
}
@Injectable()
export class HandoversService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly data: HandoversRepository,
    private readonly controllers: ControllerRepository,
    private readonly mstp: MstpRepository,
    private readonly devices: FieldDeviceService,
    private readonly engineering: EngineeringRepository,
    private readonly functions: FunctionsRepository,
    private readonly library: FunctionBlockRepository,
    private readonly hardware: HardwareRepository,
    private readonly schematics: SchematicRepository,
  ) {}
  private async planSources(tx: TenantTx, key: EngineeringScope, review: ControllerReview) {
    const ids = new Set(review.devices.map((d) => d.row.id));
    const active = await this.schematics.active(tx, key.tenantId, key.projectId);
    const open = active.flatMap((plan) =>
      plan.cases
        .filter((c) => c.action === "defer")
        .map((c) => ({ ...c, plan: planRevision(plan) })),
    );
    const origins = await this.data.origins(tx, key);
    const parents = new Map(
      [...origins, ...active].flatMap((p) => {
        const previous = previousPositions(p.revisionLog);
        return previous ? [[p.id, previous] as const] : [];
      }),
    );
    const linked = new Set(
      origins.flatMap((p) =>
        p.links.flatMap((l) => (ids.has(l.deviceId) ? [p.id + "/" + l.positionId] : [])),
      ),
    );
    const cases = open
      .filter((c) => linked.has(c.origin + "/" + c.previousId))
      .map((c) => ({
        id: c.origin + "/" + c.previousId,
        label: c.label,
        plan: (c.plan.number || c.plan.title) + " · " + c.plan.index,
        note: c.note,
      }));
    const plans = active.map((p) => {
      const relevant = new Set(p.links.filter((l) => ids.has(l.deviceId)).map((l) => l.positionId));
      const locations = p.drawing.positions.filter((pos) => relevant.has(pos.id));
      const zones = new Set(locations.map((pos) => pos.zoneId));
      const pages = new Set(locations.map((pos) => pos.page));
      const questions = planQuestions(p.drawing).filter((q) =>
        q.positionId
          ? relevant.has(q.positionId)
          : q.zoneId
            ? zones.has(q.zoneId)
            : q.page !== null && pages.has(q.page),
      );
      const positions = new Map(p.links.map((l) => [l.positionId, l.deviceId]));
      return {
        ...planRevision(p),
        id: p.id,
        questions: questions.map((q) => ({
          ...q,
          identity: q.positionId
            ? siteIdentity(parents, p.id, q.positionId)
            : (q.zoneId ?? String(q.page)),
        })),
        positions: p.drawing.positions.flatMap((pos, i) => {
          const deviceId = positions.get(pos.id);
          return deviceId && ids.has(deviceId)
            ? [
                {
                  ...pos,
                  deviceId,
                  positionId: siteIdentity(parents, p.id, pos.id),
                  ordinal: i + 1,
                },
              ]
            : [];
        }),
      };
    });
    return { plans, cases };
  }
  private async source(tx: TenantTx, tenantId: string, review: ControllerReview, lock = false) {
    const project = await this.engineering.project(tx, tenantId, review.controller, lock);
    const controllerName =
      project?.controllerName ??
      (lock ? await this.engineering.globalName(tx, tenantId, review.controller) : null);
    if (!controllerName) {
      return null;
    }
    const controllerId = review.controller.id;
    const active = project ? { tenantId, controllerId, projectId: project.id } : null;
    const key = active ?? { tenantId, controllerId, projectId: null };
    const version = await this.data.latest(tx, key);
    const hardware = (await this.hardware.read(tx, tenantId, controllerId)) ?? null;
    const expired = hardware
      ? expiredAssignments(
          hardware.modules,
          await this.hardware.reductions(tx, tenantId, controllerId, hardware.version),
        )
      : [];
    const functions = active ? await this.functions.report(tx, active) : null;
    const catalogs = [...new Set(review.devices.map((d) => d.row.catalogVersionId))];
    const sheets = handoverSheets({
      ...review,
      hardware,
      expired,
      functions,
      blocks: functions ? await this.library.blocks(tx, tenantId) : [],
      alarms: await this.data.alarms(tx, tenantId, catalogs),
      bus: await this.mstp.listByControllers(tx, [controllerId], tenantId),
      ...(active ? await this.planSources(tx, active, review) : { cases: [], plans: [] }),
      comments: await this.data.openComments(tx, key),
    });
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([project, controllerId, version, sheets]))
      .digest("hex");
    return {
      key,
      project,
      controllerName,
      sheets,
      version,
      fingerprint,
      cabinetId: review.controller.controlCabinetId,
    };
  }
  list(ctx: TenantContext, id: string, selection: Selection) {
    const { tenantId } = ctx;
    return inTenantSnapshot(this.db.db, tenantId, async (tx) => {
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok) {
        return err("NOT_FOUND" as const);
      }
      const { role, controller } = access.value;
      const project = await this.engineering.project(tx, tenantId, controller);
      const key = { tenantId, controllerId: id, projectId: project?.id ?? null };
      const canRead = mayReadHistory(role);
      if (!canRead && (selection.target || selection.before)) {
        return err("FORBIDDEN" as const);
      }
      const history = canRead
        ? await this.data.history(tx, key, ctx.member.companyType === "owner")
        : [];
      const get = async (ref: string | undefined) => {
        const found = ref && history.find((h) => h.id === ref);
        if (!found) {
          return null;
        }
        return this.data.read(tx, { ...key, projectId: found.projectId }, found.version);
      };
      const selected = await get(selection.target);
      const before = await get(selection.before);
      if ((selection.target && !selected) || (selection.before && !before)) {
        return err("NOT_FOUND" as const);
      }
      const review = !selected && project ? await this.devices.controllerReview(tx, ctx, id) : null;
      if (review && !review.ok) {
        return err("NOT_FOUND" as const);
      }
      const current = review?.ok ? await this.source(tx, tenantId, review.value) : null;
      const sheets = selected?.sheets ?? current?.sheets ?? [];
      const full =
        before && sheets.length ? [...sheets, compareHandover(before.sheets, sheets)] : sheets;
      return ok({
        project,
        canSave: !!current && !!review?.ok && editable(review.value),
        version: selected?.version ?? current?.version ?? 0,
        fingerprint: selected?.id ?? current?.fingerprint ?? "",
        history,
        sheets: full.map((s) => page(s, selection)),
      });
    });
  }
  history(
    ctx: TenantContext,
    id: string,
    projectId: string,
    version: number,
  ): Promise<Result<HandoverArchive, HandoverError>> {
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
      if (ctx.member.companyType !== "owner" && project?.id !== projectId) {
        return err("NOT_FOUND" as const);
      }
      const row = await this.data.read(tx, { tenantId, projectId, controllerId: id }, version);
      return row ? ok(row) : err("NOT_FOUND" as const);
    });
  }
  save(ctx: TenantContext, id: string, input: SaveHandover) {
    const { tenantId } = ctx;
    return inTenantResult<HandoverArchive, HandoverError>(this.db.db, tenantId, async (tx) => {
      const access = await this.devices.controllerAccess(tx, ctx, id);
      if (!access.ok || !(await this.controllers.findLocked(tx, id, tenantId, "update"))) {
        return err("NOT_FOUND");
      }
      const review = await this.devices.controllerReview(tx, ctx, id);
      if (!review.ok) {
        return err("NOT_FOUND");
      }
      if (!editable(review.value)) {
        return err("FORBIDDEN");
      }
      const current = await this.source(tx, tenantId, review.value, true);
      if (
        !current ||
        current.project?.id !== input.projectId ||
        current.version !== input.version ||
        current.fingerprint !== input.fingerprint
      ) {
        return err("VERSION_CONFLICT");
      }
      const archive = await this.append(tx, ctx, current, input.name, null);
      return archive ? ok(archive) : err("VERSION_CONFLICT");
    });
  }
  /** Die SPS-Sperre hält der Statusübergang. Bei einem Konflikt rollt auch die SPS-Revision zurück. */
  async freezeRevision(
    tx: TenantTx,
    ctx: TenantContext,
    review: ControllerReview,
    revision: { number: number; name: string },
  ) {
    const current = await this.source(tx, ctx.tenantId, review, true);
    return Boolean(
      current && (await this.append(tx, ctx, current, revision.name, revision.number)),
    );
  }
  private append(
    tx: TenantTx,
    ctx: TenantContext,
    source: NonNullable<Awaited<ReturnType<HandoversService["source"]>>>,
    name: string,
    revisionNumber: number | null,
  ) {
    const { key, cabinetId, version, sheets, project, controllerName } = source;
    return this.data.append(tx, key, cabinetId, ctx.userId, {
      controllerName,
      projectName: project?.name ?? "Ohne Projekt",
      name,
      revisionNumber,
      version: version + 1,
      sheets,
    });
  }
}
