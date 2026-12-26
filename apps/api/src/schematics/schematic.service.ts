import { isDeepStrictEqual } from "node:util";
import type { Result, Schematic } from "@infralink/domain";
import {
  projectPlanSummary,
  SITE_PAGE_SIZE,
  reconcileRevision,
  buildFieldDeviceName,
  formatGaDevice,
  cabinetRole,
  err,
  mayEditProjectTemplates,
  mayReadHistory,
  ok,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { Worker } from "node:worker_threads";
import type { TenantTx } from "../db/database.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import type { FieldDeviceError } from "../devices/field-device.service.ts";
import { LockRepository } from "../realtime/lock.repository.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { planRevision, SchematicRepository } from "./schematic.repository.ts";
import type { PlanRow } from "./schematic.repository.ts";
import type { PlanCase, SchematicLink } from "../db/schema/schematics.ts";
import { drawingSchema, linksSchema, previousPositions } from "./schematic.schemas.ts";
import type {
  ActivationBody,
  RevisionInput,
  ResolveBody,
  ConfirmBody,
  SaveBody,
  UnlinkBody,
} from "./schematic.schemas.ts";

export type PlanFailure =
  | {
      readonly code:
        | "NOT_FOUND"
        | "FORBIDDEN"
        | "DUPLICATE_INDEX"
        | "ARCHIVED"
        | "REVIEW_REQUIRED"
        | "INVALID_PLAN"
        | "PDF_BUSY"
        | "VERSION_CONFLICT"
        | "SOURCE_CHANGED"
        | "NOT_RELEASED"
        | "STALE_PREVIEW"
        | "LINKED";
    }
  | { readonly code: "DEVICE"; readonly error: FieldDeviceError };
type Outcome<T> = Result<T, PlanFailure>;
const actor = (context: TenantContext) => ({ tenantId: context.tenantId, actorId: context.userId });

async function checkPdf(bytes: Buffer, pageCount: number): Promise<Outcome<void>> {
  if (
    !/^%PDF-\d\.\d/.test(bytes.subarray(0, 8).toString("ascii")) ||
    !bytes.subarray(-1024).includes("%%EOF")
  ) {
    return err({ code: "INVALID_PLAN" });
  }
  const entry = new URL(
    import.meta.url.endsWith(".ts") ? "../plan-pdf-worker.ts" : "./plan-pdf-worker.mjs",
    import.meta.url,
  );
  const input = Uint8Array.from(bytes);
  const worker = new Worker(entry, {
    execArgv: [],
    env: {},
    resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 32 },
    stdout: true,
    stderr: true,
  });
  worker.stdout.resume();
  worker.stderr.resume();
  try {
    return await new Promise<Outcome<void>>((resolve) => {
      // Vor der Bereitschaft kennt der Worker keine Nutzdaten. Bei einem langsamen
      // Start ist das Dokument nicht ungültig, die Prüfung kann später wiederholt werden.
      let deadline = setTimeout(() => resolve(err({ code: "PDF_BUSY" })), 12_000);
      worker.once("message", (state: unknown) => {
        if (state !== "ready") {
          resolve(err({ code: "PDF_BUSY" }));
          return;
        }
        clearTimeout(deadline);
        deadline = setTimeout(() => resolve(err({ code: "INVALID_PLAN" })), 12_000);
        worker.once("message", (count: unknown) =>
          resolve(count === pageCount ? ok(undefined) : err({ code: "INVALID_PLAN" })),
        );
        worker.postMessage(input, [input.buffer]);
      });
      worker.once("error", () => resolve(err({ code: "PDF_BUSY" })));
      worker.once("exit", () => {
        clearTimeout(deadline);
        resolve(err({ code: "PDF_BUSY" }));
      });
    });
  } finally {
    await worker.terminate();
  }
}

/** FA-804 · Nur Quelle und Seite eines erkannten Symbols behalten den ursprünglichen Stand. */
function preservesOrigin(before: PlanRow, drawing: Schematic) {
  if (before.drawing.pages.length !== drawing.pages.length) {
    return false;
  }
  const positions = new Map(before.drawing.positions.map((p) => [p.id, p]));
  return drawing.positions.every((p) => {
    const initial = positions.get(p.id);
    return initial
      ? p.page === initial.page && isDeepStrictEqual(p.source, initial.source)
      : p.source === null;
  });
}

@Injectable()
export class SchematicService {
  private runningChecks = 0;

  constructor(
    private readonly database: DatabaseClient,
    private readonly projects: ProjectRepository,
    private readonly plans: SchematicRepository,
    private readonly devices: FieldDeviceService,
    private readonly names: ObjectNameRepository,
    private readonly locks: LockRepository,
  ) {}

  private access<T>(
    context: TenantContext,
    projectId: string,
    write: boolean,
    work: (tx: TenantTx, canEdit: boolean, canReadHistory: boolean) => Promise<Outcome<T>>,
  ): Promise<Outcome<T>> {
    const action = async (tx: TenantTx): Promise<Outcome<T>> => {
      const project = await this.projects.find(tx, projectId, write);
      if (!project) {
        return err({ code: "NOT_FOUND" });
      }
      const role = cabinetRole(
        context.member,
        await this.projects.assignmentsForProject(tx, context.userId, projectId),
      );
      if (!role) {
        return err({ code: "NOT_FOUND" });
      }
      const canEdit = mayEditProjectTemplates(role, project.phase, project.status);
      if (write && !canEdit) {
        return err({ code: "FORBIDDEN" });
      }
      return work(tx, canEdit, mayReadHistory(role));
    };
    return write
      ? inTenantResult(this.database.db, context.tenantId, action)
      : inTenantSnapshot(this.database.db, context.tenantId, action);
  }

  list(context: TenantContext, projectId: string) {
    return this.access(context, projectId, false, async (tx, canEdit) =>
      ok({ canEdit, ...(await this.plans.list(tx, projectId)) }),
    );
  }

  file(context: TenantContext, projectId: string, id: string) {
    return this.access(context, projectId, false, async (tx) => {
      const file = await this.plans.file(tx, projectId, id);
      return file ? ok(file) : err({ code: "NOT_FOUND" });
    });
  }

  history(context: TenantContext, projectId: string, id: string, before?: number) {
    return this.access(context, projectId, false, async (tx, _canEdit, canReadHistory) => {
      if (!canReadHistory) {
        return err({ code: "FORBIDDEN" });
      }
      if (!(await this.plans.find(tx, projectId, id))) {
        return err({ code: "NOT_FOUND" });
      }
      return ok(await this.plans.history(tx, id, before));
    });
  }

  get(context: TenantContext, projectId: string, id: string) {
    return this.access(context, projectId, false, async (tx, canEdit, canReadHistory) => {
      const row = await this.plans.find(tx, projectId, id);
      if (!row) {
        return err({ code: "NOT_FOUND" });
      }
      return ok({
        id: row.id,
        version: row.version,
        fileName: row.fileName,
        drawing: row.drawing,
        links:
          row.status === "archived"
            ? linksSchema.parse(row.frozenLinks)
            : linksSchema.parse(await this.readLinks(tx, context, row)),
        revision: planRevision(row),
        currentLinks:
          row.status === "archived"
            ? linksSchema.parse(await this.readLinks(tx, context, row))
            : undefined,
        previous: previousPositions(row.revisionLog),
        cases: row.cases,
        initialDrawing: row.initialDrawing,
        canEdit: canEdit && row.status !== "archived",
        canReadHistory,
      });
    });
  }

  overview(context: TenantContext, projectId: string, offset: number, issuesOnly: boolean) {
    return this.access(context, projectId, false, async (tx) => {
      const plans = await this.plans.active(tx, context.tenantId, projectId);
      const ids = [...new Set(plans.flatMap((plan) => plan.links.map((l) => l.deviceId)))];
      const devices = await this.deviceMap(tx, context, projectId, ids);
      const data = projectPlanSummary(
        plans.map((plan) => {
          const links = new Map(
            plan.links.map((l) => [l.positionId, devices.get(l.deviceId) ?? null]),
          );
          return {
            ...planRevision(plan),
            planId: plan.id,
            positions: plan.drawing.positions.map((p, i) => ({
              ...p,
              ordinal: i + 1,
              positionId: p.id,
              device: links.get(p.id) ?? null,
            })),
          };
        }),
      );
      const issues = data.occurrences.filter((o) => o.conflicts.length);
      const visible = issuesOnly ? issues : data.occurrences;
      return ok({
        ...data,
        issues: issues.length,
        total: visible.length,
        occurrences: visible.slice(offset, offset + SITE_PAGE_SIZE),
      });
    });
  }

  sites(context: TenantContext, deviceId: string) {
    return inTenantSnapshot(this.database.db, context.tenantId, async (tx) => {
      const allowed = cabinetRole(context.member, [])
        ? undefined
        : await this.projects.idsOfMember(tx, context.userId);
      const rows = await this.plans.sites(tx, context.tenantId, deviceId, allowed);
      return rows.flatMap((row) => {
        const ids = new Set(
          row.links.filter((l) => l.deviceId === deviceId).map((l) => l.positionId),
        );
        const { title, number, index, status } = planRevision(row);
        return row.drawing.positions.flatMap((p, i) =>
          ids.has(p.id)
            ? [
                {
                  planId: row.id,
                  projectId: row.projectId,
                  projectName: row.projectName,
                  title,
                  number,
                  index,
                  status,
                  positionId: p.id,
                  ordinal: i + 1,
                  page: p.page,
                  bmk: p.bmk,
                  label: p.label,
                },
              ]
            : [],
        );
      });
    });
  }

  private async readLinks(tx: TenantTx, context: TenantContext, plan: PlanRow) {
    if (!plan.links.length) {
      return [];
    }
    const byId = await this.deviceMap(tx, context, plan.projectId, [
      ...new Set(plan.links.map((l) => l.deviceId)),
    ]);
    const names = await this.plans.confirmationNames(tx, plan.links);
    return plan.links.map((l) => ({
      positionId: l.positionId,
      kind: l.kind,
      confirmedAt: l.confirmedAt,
      confirmedBy: names.get(l.userId) ?? null,
      device: byId.get(l.deviceId) ?? null,
    }));
  }

  private async deviceMap(
    tx: TenantTx,
    context: TenantContext,
    projectId: string,
    ids: Array<string>,
  ) {
    const scheme = await this.names.namingScheme(tx, context.tenantId);
    const devices = ids.length ? await this.plans.linked(tx, projectId, ids) : [];
    return new Map(
      devices.map((d) => {
        const ga = formatGaDevice(
          d.controllerLetter,
          d.mstpLetter ?? undefined,
          d.mstpType ?? undefined,
        );
        const name = buildFieldDeviceName(
          {
            iws: { letter: d.iwsLetter ?? "", number: d.iwsNumber ?? 0 },
            buildingGroup: d.buildingGroup,
            plant: d.plantCode,
            gaDevice: ga.ok ? ga.value : "",
            systemPart: d.systemPart,
            apparatus: d.apparatus,
            position: d.position,
          },
          scheme,
        );
        return [
          d.id,
          {
            ...d,
            name: name.ok ? name.value : "",
            roomNumber: d.roomNumberConfirmed ? d.roomNumber : null,
          },
        ] as const;
      }),
    );
  }

  async create(
    context: TenantContext,
    projectId: string,
    fileName: string,
    original: Buffer,
    drawing: Schematic,
    revision?: RevisionInput,
  ) {
    const allowed = await this.access(context, projectId, false, async (_tx, canEdit) =>
      ok(canEdit),
    );
    if (!allowed.ok) {
      return allowed;
    }
    if (!allowed.value) {
      return err({ code: "FORBIDDEN" } as const);
    }
    if (this.runningChecks >= 2) {
      return err({ code: "PDF_BUSY" } as const);
    }
    this.runningChecks++;
    try {
      const result = await checkPdf(original, drawing.pages.length);
      if (!result.ok) {
        return result;
      }
    } finally {
      this.runningChecks--;
    }
    // Während der Dateiprüfung keine DB-Sperre halten. Rechte und Projektstand beim Schreiben neu lesen.
    return this.access(context, projectId, true, async (tx) => {
      const parentRef = revision?.parent;
      const parent = parentRef
        ? await this.plans.find(tx, projectId, parentRef.id, true)
        : undefined;
      if (parentRef) {
        if (!parent) {
          return err({ code: "NOT_FOUND" });
        }
        if (parent.status !== "active" || parent.version !== parentRef.version) {
          return err({ code: "VERSION_CONFLICT" });
        }
        if (
          await this.plans.existsIndex(
            tx,
            context.tenantId,
            projectId,
            parent.seriesId,
            revision.index,
          )
        ) {
          return err({ code: "DUPLICATE_INDEX" });
        }
      }
      const heading = revision
        ? {
            title: revision.title.trim(),
            trade: revision.trade.trim(),
            number: revision.number.trim(),
          }
        : null;
      return ok(
        await this.plans.insert(
          tx,
          actor(context),
          projectId,
          fileName,
          original,
          drawing,
          heading,
          revision?.index ?? "1",
          parent,
        ),
      );
    });
  }

  private change<T>(
    context: TenantContext,
    projectId: string,
    id: string,
    version: number,
    work: (tx: TenantTx, before: PlanRow) => Promise<Outcome<T>>,
  ) {
    return this.access<T>(context, projectId, true, async (tx) => {
      const before = await this.plans.find(tx, projectId, id, true);
      if (!before) {
        return err({ code: "NOT_FOUND" });
      }
      if (before.status === "archived") {
        return err({ code: "ARCHIVED" });
      }
      if (before.version !== version) {
        return err({ code: "VERSION_CONFLICT" });
      }
      return work(tx, before);
    });
  }

  /** FA-812 · Die API berechnet die Vorschau unter der Projektsperre aus beiden gespeicherten Zeichnungen neu. */
  activate(context: TenantContext, projectId: string, id: string, body: ActivationBody) {
    return this.change(context, projectId, id, body.version, async (tx, next) => {
      const before = await this.plans.find(tx, projectId, body.previous.id, true);
      if (!before || before.seriesId !== next.seriesId) {
        return err({ code: "NOT_FOUND" });
      }
      if (
        next.status !== "review" ||
        before.status !== "active" ||
        before.version !== body.previous.version
      ) {
        return err({ code: "VERSION_CONFLICT" });
      }
      const merged = reconcileRevision(
        before.initialDrawing,
        before.drawing,
        next.drawing,
        body.decisions,
        body.choices,
        next.initialDrawing,
      );
      if (!merged.ok || merged.value.unresolved) {
        return err({ code: "REVIEW_REQUIRED" });
      }
      const available = new Set(merged.value.fields.map((f) => f.key));
      if (body.choices.some((c) => !available.delete(c.key))) {
        return err({ code: "REVIEW_REQUIRED" });
      }
      const checked = drawingSchema.safeParse(merged.value.drawing);
      if (!checked.success) {
        return err({ code: "REVIEW_REQUIRED" });
      }
      await this.plans.lockSnapshot(tx, context.tenantId, projectId, [
        ...new Set([...before.links, ...next.links].map((l) => l.deviceId)),
      ]);
      const snapshot = linksSchema.parse(await this.readLinks(tx, context, before));
      const transfer = await this.transfer(tx, context, before, next, body, snapshot);
      if (!transfer.ok) {
        return transfer;
      }
      const by = actor(context);
      await this.plans.update(tx, by, before, before.drawing, before.links, {
        status: "archived",
        frozenLinks: snapshot,
      });
      return ok(
        await this.plans.update(tx, by, next, checked.data, transfer.value.links, {
          status: "active",
          cases: transfer.value.cases,
          revisionLog: [
            JSON.stringify(body.previous),
            ...body.decisions.map((d) => JSON.stringify(d)),
            ...body.choices.map((c) => JSON.stringify(c)),
          ],
        }),
      );
    });
  }

  private async transfer(
    tx: TenantTx,
    context: TenantContext,
    before: PlanRow,
    next: PlanRow,
    body: ActivationBody,
    snapshot: ReturnType<typeof linksSchema.parse>,
  ): Promise<Outcome<{ links: Array<SchematicLink>; cases: Array<PlanCase> }>> {
    const links = [...next.links],
      now = new Date().toISOString();
    const existing = new Map(links.map((l) => [l.positionId, l]));
    const devices = new Map(snapshot.map((l) => [l.positionId, l.device]));
    const positions = new Map(before.drawing.positions.map((p) => [p.id, p]));
    const cases = before.cases.filter((c) => c.action === "defer");
    const transferring = new Set<string>();
    for (const d of body.decisions) {
      const p = positions.get(d.previousId);
      if (!p) {
        return err({ code: "REVIEW_REQUIRED" });
      }
      if (d.action !== "match") {
        cases.push({
          origin: before.id,
          previousId: p.id,
          action: d.action,
          label: p.bmk || p.label,
          note: "",
          targetId: null,
        });
        continue;
      }
      const device = devices.get(d.previousId);
      const prior = existing.get(d.targetId);
      if (
        prior &&
        devices.has(d.previousId) &&
        prior.deviceId !== device?.id &&
        !d.keepDifferentLink
      ) {
        return err({ code: "REVIEW_REQUIRED" });
      }
      if (!d.link) {
        continue;
      }
      if (!device || device.version !== d.deviceVersion) {
        return err({ code: "STALE_PREVIEW" });
      }
      if (prior) {
        if (prior.deviceId !== device.id) {
          return err({ code: "LINKED" });
        }
        continue;
      }
      transferring.add(device.id);
      links.push({
        positionId: d.targetId,
        deviceId: device.id,
        kind: "link",
        confirmedAt: now,
        userId: context.userId,
      });
    }
    if (transferring.size) {
      const holder = await this.locks.heldByOther(tx, [...transferring], context.userId);
      if (holder) {
        return err({ code: "DEVICE", error: { code: "LOCKED", holder } });
      }
    }
    return ok({ links, cases });
  }

  resolve(context: TenantContext, projectId: string, id: string, body: ResolveBody) {
    return this.change(context, projectId, id, body.version, async (tx, row) => {
      const target = row.cases.find(
        (c) => c.origin === body.origin && c.previousId === body.previousId && c.action === "defer",
      );
      if (
        row.status !== "active" ||
        !target ||
        (body.targetId && !row.drawing.positions.some((p) => p.id === body.targetId))
      ) {
        return err({ code: "REVIEW_REQUIRED" });
      }
      const cases = row.cases.map((c): PlanCase =>
        c === target
          ? {
              ...c,
              action: body.targetId ? "resolved" : "remove",
              targetId: body.targetId,
              note: body.note.trim(),
            }
          : c,
      );
      return ok(
        await this.plans.update(tx, actor(context), row, row.drawing, row.links, { cases }),
      );
    });
  }

  /** FA-806 · Die gewählte Position und das Feldgerät werden in einer Transaktion bestätigt. */
  confirm(context: TenantContext, projectId: string, id: string, body: ConfirmBody) {
    return this.change(context, projectId, id, body.version, async (tx, before) => {
      if (!before.drawing.positions.some((p) => p.id === body.positionId)) {
        return err({ code: "NOT_FOUND" });
      }
      if (before.links.some((l) => l.positionId === body.positionId)) {
        return err({ code: "LINKED" });
      }
      if (!(await this.plans.hasController(tx, projectId, body.controllerId))) {
        return err({ code: "NOT_FOUND" });
      }
      const result = await this.confirmDevice(tx, context, projectId, body);
      if (!result.ok) {
        return result;
      }
      const deviceId = result.value;
      const links = [
        ...before.links,
        {
          positionId: body.positionId,
          deviceId,
          kind: body.kind,
          userId: context.userId,
          confirmedAt: new Date().toISOString(),
        },
      ];
      const saved = await this.plans.update(tx, actor(context), before, before.drawing, links);
      return ok({ ...saved, deviceId });
    });
  }

  private async confirmDevice(
    tx: TenantTx,
    context: TenantContext,
    projectId: string,
    body: ConfirmBody,
  ): Promise<Outcome<string>> {
    if (body.kind === "link") {
      const device = await this.plans.existing(tx, body.deviceId, body.controllerId, body.plantId);
      if (!device) {
        return err({ code: "NOT_FOUND" });
      }
      if (device.version !== body.deviceVersion) {
        return err({ code: "STALE_PREVIEW" });
      }
      const held = await this.locks.heldByOther(tx, [device.id], context.userId);
      if (held) {
        return err({ code: "DEVICE", error: { code: "LOCKED", holder: held } });
      }
      return ok(device.id);
    }
    const created = await this.devices.createFromPlan(
      tx,
      context,
      projectId,
      body.controllerId,
      { ...body.device, position: body.device.position },
      body.previewKey,
    );
    if (created.ok) {
      return ok(created.value.id);
    }
    const error = created.error;
    if (error.code === "NOT_RELEASED" || error.code === "STALE_PREVIEW") {
      return err(error);
    }
    return err({ code: "DEVICE", error });
  }

  /** FA-808 · Die Korrektur betrifft allein den Plan. Auch bei einem Schrankwechsel bleibt das Gerät unangetastet. */
  unlink(context: TenantContext, projectId: string, id: string, body: UnlinkBody) {
    return this.change(context, projectId, id, body.version, async (tx, before) => {
      const links = before.links.filter((l) => l.positionId !== body.positionId);
      if (links.length === before.links.length) {
        return err({ code: "NOT_FOUND" });
      }
      return ok(await this.plans.update(tx, actor(context), before, before.drawing, links));
    });
  }

  save(context: TenantContext, projectId: string, id: string, body: SaveBody) {
    return this.change(context, projectId, id, body.version, async (tx, before) => {
      if (!preservesOrigin(before, body.drawing)) {
        return err({ code: "SOURCE_CHANGED" });
      }
      const positions = new Set(body.drawing.positions.map((p) => p.id));
      if (before.links.some((l) => !positions.has(l.positionId))) {
        return err({ code: "LINKED" });
      }
      return ok(await this.plans.update(tx, actor(context), before, body.drawing, before.links));
    });
  }
}
