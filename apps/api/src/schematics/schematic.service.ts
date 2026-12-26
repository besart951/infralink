import { isDeepStrictEqual } from "node:util";
import type { Result, Schematic } from "@infralink/domain";
import {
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
import { SchematicRepository } from "./schematic.repository.ts";
import type { PlanRow } from "./schematic.repository.ts";
import type { ConfirmBody, SaveBody, UnlinkBody } from "./schematic.schemas.ts";

export type PlanFailure =
  | {
      readonly code:
        | "NOT_FOUND"
        | "FORBIDDEN"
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
      ok({ canEdit, plans: await this.plans.list(tx, projectId) }),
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
        links: await this.readLinks(tx, context, row),
        canEdit,
        canReadHistory,
      });
    });
  }

  private async readLinks(tx: TenantTx, context: TenantContext, plan: PlanRow) {
    if (!plan.links.length) {
      return [];
    }
    const scheme = await this.names.namingScheme(tx, context.tenantId);
    const devices = await this.plans.linked(
      tx,
      plan.projectId,
      plan.links.map((l) => l.deviceId),
    );
    const byId = new Map(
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
    const names = await this.plans.confirmationNames(tx, plan.links);
    return plan.links.map((l) => ({
      positionId: l.positionId,
      kind: l.kind,
      confirmedAt: l.confirmedAt,
      confirmedBy: names.get(l.userId) ?? null,
      device: byId.get(l.deviceId) ?? null,
    }));
  }

  async create(
    context: TenantContext,
    projectId: string,
    fileName: string,
    original: Buffer,
    drawing: Schematic,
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
    return this.access(context, projectId, true, async (tx) =>
      ok(await this.plans.insert(tx, actor(context), projectId, fileName, original, drawing)),
    );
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
      if (before.version !== version) {
        return err({ code: "VERSION_CONFLICT" });
      }
      return work(tx, before);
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
