import type {
  CatalogCombination,
  CatalogContent,
  CatalogDiff,
  CatalogIssue,
  Result,
  TemplateChange,
  TemplateObject,
  TemplateObjectsError,
} from "@infralink/domain";
import {
  CATALOG_SHEET_NAMES,
  b4RequestPart,
  isInvalidRoomCode,
  canManageCatalog,
  checkTemplateObjects,
  canRequestB4,
  diffCatalog,
  diffTemplates,
  err,
  nextCatalogContent,
  ok,
  parseCatalog,
  withTemplateVersions,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { recordChange } from "../db/change-log.ts";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { inTenantResult, inTenantTransaction } from "../db/tenant-transactions.ts";
import { readWorkbookSheets } from "../imports/workbook.ts";
import type { Actor } from "../structure/actor.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { B4RequestRepository, CatalogUsageRepository } from "./catalog-usage.repository.ts";
import type {
  B4RequestRow,
  CabinetScope,
  DeviceUse,
  ReplacementReason,
} from "./catalog-usage.repository.ts";
import { CatalogRepository, toCatalogTemplate } from "./catalog.repository.ts";
import type { CatalogVersionRow, TemplateRow } from "./catalog.repository.ts";

export type CatalogError =
  | { readonly code: "OBJECTS"; readonly error: TemplateObjectsError }
  | { readonly code: "FORBIDDEN" }
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "VERSION_CONFLICT" }
  | { readonly code: "DUPLICATE"; readonly constraint: string }
  | { readonly code: "INVALID_REFERENCE"; readonly constraint: string }
  | { readonly code: "CHECK_FAILED"; readonly constraint: string }
  | { readonly code: "PUBLISHED" }
  | { readonly code: "NO_CATALOG" }
  | { readonly code: "NOT_A_WORKBOOK" }
  | { readonly code: "SHEET_MISSING"; readonly sheet: string }
  | { readonly code: "SHEET_LAYOUT"; readonly sheet: string; readonly expected: string }
  | { readonly code: "PR-06" }
  | { readonly code: "NO_PLANT_RANGE"; readonly plantCode: number }
  | { readonly code: "COMBINATION_EXISTS" }
  | { readonly code: "DECIDED" }
  | {
      readonly code: "BASE_OUTDATED";
      readonly baseNumber: number | null;
      readonly latestNumber: number;
    }
  | { readonly code: "REQUEST_EXISTS" };

const FORBIDDEN = { code: "FORBIDDEN" } as const;
const NOT_FOUND = { code: "NOT_FOUND" } as const;

function actorOf(context: TenantContext): Actor {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function fromWrite(error: WriteError): CatalogError {
  return error.code === "FA-304" ? { code: "CHECK_FAILED", constraint: "FA-304" } : error;
}

export type CatalogImportReport = {
  readonly diff: CatalogDiff;
  readonly issues: ReadonlyArray<CatalogIssue>;
  readonly counts: {
    readonly templates: number;
    readonly stateTexts: number;
    readonly notificationClasses: number;
    readonly combinations: number;
    readonly plantCodeRanges: number;
  };
  readonly version: CatalogVersionRow | undefined;
};

export type Replacement = DeviceUse & { readonly reason: ReplacementReason };

export type OutdatedDevice = DeviceUse & {
  readonly latestVersion: number;
  readonly changes: ReadonlyArray<TemplateChange>;
};

/**
 * Kataloge (Pflichtenheft 4.4, 6.3): Versionen, Import der Mastervorlage, Vorlagen, B4-Einträge und -Anträge,
 * veraltete Geräte. Ändern und Veröffentlichen nur Bauherr/MTE (FA-403); lesen dürfen alle Mitglieder.
 */
@Injectable()
export class CatalogService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly catalog: CatalogRepository,
    private readonly usage: CatalogUsageRepository,
    private readonly requests: B4RequestRepository,
    private readonly projects: ProjectRepository,
  ) {}

  private read<T>(context: TenantContext, work: (tx: TenantTx) => Promise<T>): Promise<T> {
    return inTenantTransaction(this.database.db, context.tenantId, work);
  }

  private write<T>(
    context: TenantContext,
    work: (tx: TenantTx) => Promise<Result<T, CatalogError>>,
  ): Promise<Result<T, CatalogError>> {
    return inTenantResult(this.database.db, context.tenantId, work);
  }

  private async draft(tx: TenantTx, id: string): Promise<Result<CatalogVersionRow, CatalogError>> {
    const version = await this.catalog.findVersion(tx, id);
    if (version === undefined) {
      return err(NOT_FOUND);
    }
    return version.status === "draft" ? ok(version) : err({ code: "PUBLISHED" });
  }

  // ── Versionen (FA-402, FA-403) ────────────────────────────────────────────

  async listVersions(context: TenantContext): Promise<ReadonlyArray<CatalogVersionRow>> {
    return this.read(context, (tx) => this.catalog.listVersions(tx));
  }

  /** Version mit Inhalt; ohne Angabe die neueste veröffentlichte (Bibliothek, FA-555). */
  async version(
    context: TenantContext,
    id: string | undefined,
  ): Promise<
    Result<{ readonly version: CatalogVersionRow; readonly content: CatalogContent }, CatalogError>
  > {
    return this.read(context, async (tx) => {
      const version =
        id === undefined
          ? await this.catalog.latestPublished(tx)
          : await this.catalog.findVersion(tx, id);
      if (version === undefined) {
        return err(id === undefined ? { code: "NO_CATALOG" } : NOT_FOUND);
      }
      return ok({ version, content: await this.catalog.content(tx, version.id) });
    });
  }

  /** Neuer Entwurf als Kopie der neuesten veröffentlichten Version (oder leer). */
  async createDraft(
    context: TenantContext,
    label: string,
  ): Promise<Result<CatalogVersionRow, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      await this.catalog.lock(tx);
      const latest = await this.catalog.latestPublished(tx);
      const content =
        latest === undefined
          ? nextCatalogContent(undefined, EMPTY_PARSED)
          : await this.catalog.content(tx, latest.id);
      const created = await this.catalog.createDraft(
        tx,
        actorOf(context),
        label,
        content,
        latest?.number,
      );
      return created.ok ? created : err(fromWrite(created.error));
    });
  }

  async deleteDraft(context: TenantContext, id: string): Promise<Result<undefined, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const draft = await this.draft(tx, id);
      if (!draft.ok) {
        return draft;
      }
      const deleted = await this.catalog.deleteDraft(tx, actorOf(context), draft.value);
      return deleted.ok ? deleted : err(fromWrite(deleted.error));
    });
  }

  /** Veröffentlichen, nur Bauherr/MTE; danach unveränderlich (FA-403). */
  async publish(
    context: TenantContext,
    id: string,
    expectedVersion: number,
  ): Promise<Result<CatalogVersionRow, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      await this.catalog.lock(tx);
      const draft = await this.draft(tx, id);
      if (!draft.ok) {
        return draft;
      }
      return this.publishDraft(tx, actorOf(context), draft.value, expectedVersion);
    });
  }

  /**
   * Veröffentlicht nur einen Entwurf, der auf der neuesten veröffentlichten Version beruht; sonst gingen deren
   * Änderungen verloren (zwei Entwürfe nacheinander). Aufrufer halten die Katalogsperre.
   */
  private async publishDraft(
    tx: TenantTx,
    actor: Actor,
    draft: CatalogVersionRow,
    expectedVersion: number,
  ): Promise<Result<CatalogVersionRow, CatalogError>> {
    const latest = await this.catalog.latestPublished(tx);
    if (latest !== undefined && draft.baseNumber !== latest.number) {
      return err({
        code: "BASE_OUTDATED",
        baseNumber: draft.baseNumber,
        latestNumber: latest.number,
      });
    }
    const previous =
      latest === undefined
        ? []
        : (await this.catalog.templates(tx, latest.id)).map(toCatalogTemplate);
    const current = (await this.catalog.templates(tx, draft.id)).map(toCatalogTemplate);
    const history = await this.catalog.templateVersionHistory(tx);
    const versions = new Map(
      withTemplateVersions(previous, current, history).map((template) => [
        template.pattern,
        template.version,
      ]),
    );
    const published = await this.catalog.publish(tx, actor, draft, expectedVersion, versions);
    return published.ok ? published : err(fromWrite(published.error));
  }

  // ── Import der Mastervorlage (Pflichtenheft 6.3) ──────────────────────────

  /** Prüfbericht ohne Speichern; mit `label` entsteht ein Entwurf, den der Bauherr danach veröffentlicht. */
  async importMaster(
    context: TenantContext,
    file: Buffer,
    label: string | undefined,
  ): Promise<Result<CatalogImportReport, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    const sheets = await readWorkbookSheets(file, Object.values(CATALOG_SHEET_NAMES));
    if (!sheets.ok) {
      return err(sheets.error);
    }
    const table = (name: string) => sheets.value.get(name) ?? [];
    const parsed = parseCatalog({
      definition: table(CATALOG_SHEET_NAMES.definition),
      stateTexts: table(CATALOG_SHEET_NAMES.stateTexts),
      notificationClasses: table(CATALOG_SHEET_NAMES.notificationClasses),
      designations: table(CATALOG_SHEET_NAMES.designations),
      hierarchy: table(CATALOG_SHEET_NAMES.hierarchy),
    });
    if (!parsed.ok) {
      return err(parsed.error);
    }
    return this.write(context, async (tx): Promise<Result<CatalogImportReport, CatalogError>> => {
      if (label !== undefined) {
        await this.catalog.lock(tx);
      }
      const latest = await this.catalog.latestPublished(tx);
      const previous = latest === undefined ? undefined : await this.catalog.content(tx, latest.id);
      const report = {
        diff: diffCatalog(previous, parsed.value),
        issues: parsed.value.issues,
        counts: {
          templates: parsed.value.templates.length,
          stateTexts: parsed.value.stateTexts.length,
          notificationClasses: parsed.value.notificationClasses.length,
          combinations: parsed.value.combinations.length,
          plantCodeRanges: parsed.value.plantCodeRanges.length,
        },
      };
      if (label === undefined) {
        return ok({ ...report, version: undefined });
      }
      const created = await this.catalog.createDraft(
        tx,
        actorOf(context),
        label,
        nextCatalogContent(previous, parsed.value, await this.catalog.templateVersionHistory(tx)),
        latest?.number,
      );
      return created.ok ? ok({ ...report, version: created.value }) : err(fromWrite(created.error));
    });
  }

  // ── Vorlagen und B4-Einträge im Entwurf (FA-401, FA-404, FA-408) ──────────

  async saveTemplate(
    context: TenantContext,
    versionId: string,
    expectedVersion: number,
    values: {
      readonly pattern: string;
      readonly title: string;
      readonly category: string;
      readonly objects: ReadonlyArray<TemplateObject>;
    },
  ): Promise<Result<TemplateRow, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const draft = await this.draft(tx, versionId);
      if (!draft.ok) {
        return draft;
      }
      const touched = await this.catalog.touchDraft(tx, draft.value, expectedVersion);
      if (!touched.ok) {
        return err(fromWrite(touched.error));
      }
      const classes = await this.catalog.classes(tx, versionId);
      const checked = checkTemplateObjects(
        values.objects,
        classes.map((row) => row.number),
      );
      if (!checked.ok) {
        return err({ code: "OBJECTS", error: checked.error });
      }
      const saved = await this.catalog.saveTemplate(tx, actorOf(context), touched.value, values);
      return saved.ok ? saved : err(fromWrite(saved.error));
    });
  }

  async setCombinationStatus(
    context: TenantContext,
    versionId: string,
    expectedVersion: number,
    combination: CatalogCombination,
    status: "active" | "retiring",
  ): Promise<Result<undefined, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const draft = await this.draft(tx, versionId);
      if (!draft.ok) {
        return draft;
      }
      const touched = await this.catalog.touchDraft(tx, draft.value, expectedVersion);
      if (!touched.ok) {
        return err(fromWrite(touched.error));
      }
      const updated = await this.catalog.setCombinationStatus(
        tx,
        actorOf(context),
        touched.value,
        combination,
        status,
      );
      return updated.ok ? updated : err(fromWrite(updated.error));
    });
  }

  // ── Verwendung: veraltet und «Ersatz nötig» (FA-404, FA-405) ──────────────

  /** Sichtbare Schaltschränke: Bauherr alle, andere die ihrer Projekte; optional auf ein Projekt eingegrenzt. */
  private async cabinetScope(
    tx: TenantTx,
    context: TenantContext,
    projectId: string | undefined,
  ): Promise<CabinetScope> {
    const inProject =
      projectId === undefined ? undefined : await this.projects.cabinetIds(tx, projectId);
    if (canManageCatalog(context.member)) {
      return inProject;
    }
    const own = await this.projects.cabinetIdsOfMember(tx, context.userId);
    if (inProject === undefined) {
      return own;
    }
    const ownSet = new Set(own);
    return inProject.filter((id) => ownSet.has(id));
  }

  async outdated(
    context: TenantContext,
    projectId: string | undefined,
  ): Promise<Result<ReadonlyArray<OutdatedDevice>, CatalogError>> {
    return this.read(context, async (tx) => {
      const latest = await this.catalog.latestPublished(tx);
      if (latest === undefined) {
        return ok([]);
      }
      const rows = await this.usage.outdated(
        tx,
        latest.id,
        await this.cabinetScope(tx, context, projectId),
      );
      const diffs = new Map<string, ReadonlyArray<TemplateChange>>();
      const result: Array<OutdatedDevice> = [];
      for (const row of rows) {
        const key = `${row.catalogVersionId}|${row.templatePattern}`;
        let changes = diffs.get(key);
        if (changes === undefined) {
          const before = await this.usage.template(tx, row.catalogVersionId, row.templatePattern);
          const after = await this.usage.template(tx, latest.id, row.templatePattern);
          changes =
            before === undefined || after === undefined
              ? []
              : diffTemplates(toCatalogTemplate(before), toCatalogTemplate(after));
          diffs.set(key, changes);
        }
        result.push({ ...row, changes });
      }
      for (const row of await this.usage.outdatedFromProjectTemplates(
        tx,
        await this.cabinetScope(tx, context, projectId),
      )) {
        const id = row.projectTemplateId ?? "";
        const key = `project|${id}|${row.templateVersion}|${row.latestVersion}`;
        let changes = diffs.get(key);
        if (changes === undefined) {
          const before = await this.usage.projectTemplateRevision(tx, id, row.templateVersion);
          const after = await this.usage.projectTemplateRevision(tx, id, row.latestVersion);
          changes =
            before === undefined || after === undefined
              ? []
              : diffTemplates(
                  { ...before, version: row.templateVersion },
                  { ...after, version: row.latestVersion },
                );
          diffs.set(key, changes);
        }
        result.push({ ...row, changes });
      }
      return ok(result);
    });
  }

  async needingReplacement(
    context: TenantContext,
    projectId: string | undefined,
  ): Promise<Result<ReadonlyArray<Replacement>, CatalogError>> {
    return this.read(context, async (tx) => {
      const latest = await this.catalog.latestPublished(tx);
      if (latest === undefined) {
        return ok([]);
      }
      return ok(
        await this.usage.needingReplacement(
          tx,
          latest.id,
          await this.cabinetScope(tx, context, projectId),
        ),
      );
    });
  }

  // ── B4-Anträge (FA-406, FA-407) ───────────────────────────────────────────

  async listRequests(context: TenantContext): Promise<ReadonlyArray<B4RequestRow>> {
    return this.read(context, async (tx) => {
      const rows = await this.requests.list(tx);
      // Bauherr sieht alle Anträge; andere ihre eigenen.
      return canManageCatalog(context.member)
        ? rows
        : rows.filter((row) => row.requestedBy === context.userId);
    });
  }

  async createRequest(
    context: TenantContext,
    values: {
      readonly plantCode: number;
      readonly systemPart: string;
      readonly apparatus: string;
      readonly reason: string;
      readonly fieldDeviceId: string | null;
    },
  ): Promise<Result<B4RequestRow, CatalogError>> {
    if (!canRequestB4(context.member)) {
      return err(FORBIDDEN);
    }
    const systemPart = b4RequestPart(values.systemPart);
    if (!systemPart) {
      return err({ code: "PR-06" });
    }
    const request = { ...values, systemPart };
    return this.write(context, async (tx) => {
      if (request.fieldDeviceId !== null) {
        const cabinetId = await this.requests.cabinetOfDevice(tx, request.fieldDeviceId);
        const scope = await this.cabinetScope(tx, context, undefined);
        if (cabinetId === undefined || (scope !== undefined && !scope.includes(cabinetId))) {
          return err({ code: "INVALID_REFERENCE", constraint: "b4_request_field_device" });
        }
      }
      const latest = await this.catalog.latestPublished(tx);
      if (latest === undefined) {
        return err({ code: "NO_CATALOG" });
      }
      const content = await this.catalog.content(tx, latest.id);
      const range = narrowestRange(content, request.plantCode);
      if (range === undefined) {
        return err({ code: "NO_PLANT_RANGE", plantCode: request.plantCode });
      }
      const exists = content.combinations.some(
        (entry) =>
          entry.status === "active" &&
          entry.systemPart === request.systemPart &&
          entry.apparatus === request.apparatus &&
          request.plantCode >= entry.plantCodeRange.from &&
          request.plantCode <= entry.plantCodeRange.to,
      );
      if (exists) {
        return err({ code: "COMBINATION_EXISTS" });
      }
      if ((await this.requests.openFor(tx, request)) !== undefined) {
        return err({ code: "REQUEST_EXISTS" });
      }
      const created = await this.requests.create(tx, actorOf(context), request);
      return created.ok ? created : err(fromWrite(created.error));
    });
  }

  /**
   * Entscheid (FA-407). Freigabe: neue Version = neueste veröffentlichte + Kombination, sofort veröffentlicht; offene
   * Entwürfe erhalten die Kombination ebenfalls, damit sie beim Veröffentlichen nicht verloren geht.
   */
  async decideRequest(
    context: TenantContext,
    id: string,
    expectedVersion: number,
    decision: { readonly approve: boolean; readonly note: string | null },
  ): Promise<Result<B4RequestRow, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const request = await this.requests.find(tx, id);
      if (request === undefined) {
        return err(NOT_FOUND);
      }
      if (request.status !== "open") {
        return err({ code: "DECIDED" });
      }
      const actor = actorOf(context);
      if (!decision.approve) {
        const rejected = await this.requests.decide(tx, actor, request, expectedVersion, {
          status: "rejected",
          note: decision.note,
          catalogVersionId: null,
        });
        return rejected.ok ? rejected : err(fromWrite(rejected.error));
      }
      // FA-407: Alte fehlerhafte Anträge können weiterhin abgelehnt werden.
      if (isInvalidRoomCode(request.systemPart)) {
        return err({ code: "PR-06" });
      }
      await this.catalog.lock(tx);
      const latest = await this.catalog.latestPublished(tx);
      if (latest === undefined) {
        return err({ code: "NO_CATALOG" });
      }
      const content = await this.catalog.content(tx, latest.id);
      const range = narrowestRange(content, request.plantCode);
      if (range === undefined) {
        return err({ code: "NO_PLANT_RANGE", plantCode: request.plantCode });
      }
      const combination: CatalogCombination = {
        plantCodeRange: { from: range.from, to: range.to },
        systemPart: request.systemPart,
        apparatus: request.apparatus,
      };
      const label = `${latest.label} + B4 ${request.systemPart}${request.apparatus} (${range.from}–${range.to})`;
      const created = await this.catalog.createDraft(tx, actor, label, content, latest.number);
      if (!created.ok) {
        return err(fromWrite(created.error));
      }
      const added = await this.catalog.addCombination(
        tx,
        context.tenantId,
        created.value.id,
        combination,
      );
      if (!added.ok) {
        return err(fromWrite(added.error));
      }
      const published = await this.publishDraft(tx, actor, created.value, created.value.version);
      if (!published.ok) {
        return published;
      }
      // Entwürfe auf der bisherigen Version erhalten die Kombination und beruhen danach auf der neuen; so bleiben sie
      // veröffentlichbar, ohne die Freigabe rückgängig zu machen.
      for (const draft of await this.catalog.draftsOn(tx, latest.number)) {
        const extended = await this.catalog.addCombination(
          tx,
          context.tenantId,
          draft.id,
          combination,
        );
        if (!extended.ok) {
          return err(fromWrite(extended.error));
        }
        const rebased = await this.catalog.touchDraft(
          tx,
          draft,
          draft.version,
          published.value.number,
        );
        if (!rebased.ok) {
          return err(fromWrite(rebased.error));
        }
        await recordChange(tx, {
          visibility: { kind: "tenant" },
          ...actor,
          entity: "catalog_version",
          entityId: draft.id,
          operation: "update",
          version: rebased.value.version,
          oldValues: { baseNumber: draft.baseNumber },
          newValues: {
            baseNumber: published.value.number,
            combination: `${range.from}-${range.to} ${request.systemPart}${request.apparatus}`,
          },
        });
      }
      const approved = await this.requests.decide(tx, actor, request, expectedVersion, {
        status: "approved",
        note: decision.note,
        catalogVersionId: published.value.id,
      });
      return approved.ok ? approved : err(fromWrite(approved.error));
    });
  }

  /** Projekt an eine veröffentlichte Katalogversion binden (FA-402, Issue #48). */
  async bindProject(
    context: TenantContext,
    projectId: string,
    expectedVersion: number,
    catalogVersionId: string,
  ): Promise<Result<undefined, CatalogError>> {
    if (!canManageCatalog(context.member)) {
      return err(FORBIDDEN);
    }
    return this.write(context, async (tx) => {
      const project = await this.projects.find(tx, projectId);
      const version = await this.catalog.findVersion(tx, catalogVersionId);
      if (project === undefined || version === undefined) {
        return err(NOT_FOUND);
      }
      if (version.status !== "published") {
        return err({ code: "CHECK_FAILED", constraint: "catalog_version_published" });
      }
      const updated = await this.projects.update(tx, actorOf(context), project, expectedVersion, {
        catalogVersionId,
      });
      return updated.ok ? ok(undefined) : err(fromWrite(updated.error));
    });
  }
}

/** Der engste Anlageart-Bereich, der den Code enthält, z. B. 5411–5449 vor 5411–5499. */
function narrowestRange(content: CatalogContent, plantCode: number) {
  return content.plantCodeRanges
    .filter((range) => plantCode >= range.from && plantCode <= range.to)
    .toSorted((left, right) => left.to - left.from - (right.to - right.from))[0];
}

const EMPTY_PARSED = {
  templates: [],
  stateTexts: [],
  notificationClasses: [],
  systemParts: [],
  apparatus: [],
  plantCodeRanges: [],
  combinations: [],
  issues: [],
};
