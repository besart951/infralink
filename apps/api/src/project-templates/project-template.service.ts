import type {
  CatalogTemplate,
  TemplateObjectsError as ObjectsError,
  Result,
  Role,
  TemplateChange,
  TemplateObject,
} from "@infralink/domain";
import {
  cabinetRole,
  b4RequestPart,
  checkTemplateObjects,
  diffTemplates,
  err,
  mayConfirmProjectTemplates,
  mayEditProjectTemplates,
  nextProjectVariant,
  ok,
  parseTemplatePattern,
  projectTemplateChanges,
  rebaseProjectTemplate,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { B4RequestRepository } from "../catalog/catalog-usage.repository.ts";
import { CatalogRepository, toCatalogTemplate } from "../catalog/catalog.repository.ts";
import type { TemplateReference } from "../catalog/catalog.repository.ts";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { inTenantResult } from "../db/tenant-transactions.ts";
import type { Actor } from "../structure/actor.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import type { ProjectRow } from "../structure/project.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { ProjectTemplateRepository, toProjectTemplate } from "./project-template.repository.ts";
import type { ProjectTemplateRow } from "./project-template.repository.ts";

export type ProjectTemplateServiceError =
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "FORBIDDEN" }
  | { readonly code: "VERSION_CONFLICT" }
  | { readonly code: "NO_CATALOG" }
  | { readonly code: "BASE_MISSING"; readonly pattern: string }
  | { readonly code: "PR-06" }
  | { readonly code: "PATTERN"; readonly pattern: string }
  | { readonly code: "OBJECTS"; readonly error: ObjectsError }
  | { readonly code: "IN_USE"; readonly devices: number }
  | { readonly code: "BASE_CURRENT" }
  | { readonly code: "IN_CATALOG"; readonly pattern: string }
  | { readonly code: "DUPLICATE" };

/** Projektvorlage mit dem, was Liste und Prüfung brauchen (FA-409 bis FA-413, PR-18). */
export type ProjectTemplateView = ProjectTemplateRow & {
  readonly deviceCount: number;
  /** Geräte auf einer älteren Revision: ihr Stand ist nicht der, den die Prüfung zeigt (PR-18, FA-405). */
  readonly olderDeviceCount: number;
  /** Unterschiede zur Katalogvorlage (PR-18). */
  readonly changes: ReadonlyArray<TemplateChange>;
  /** Neuere Basis in der neuesten veröffentlichten Katalogversion (FA-413). */
  readonly latestBase:
    | { readonly version: number; readonly changes: ReadonlyArray<TemplateChange> }
    | undefined;
};

export type ProjectTemplateList = {
  readonly templates: ReadonlyArray<ProjectTemplateView>;
  readonly canEdit: boolean;
  readonly canConfirm: boolean;
};

export type CreateProjectTemplate =
  | {
      /** Variante einer Katalogvorlage (FA-409, FA-410). */
      readonly kind: "variant";
      readonly basePattern: string;
      readonly title?: string;
      readonly objects?: ReadonlyArray<TemplateObject>;
    }
  | {
      /** Neuer Apparat ohne Katalogvorlage, mit B4-Antrag (FA-411). */
      readonly kind: "new";
      readonly pattern: string;
      readonly title: string;
      readonly category: string;
      readonly objects: ReadonlyArray<TemplateObject>;
      readonly plantCode: number;
      readonly b4SystemPart?: string;
      readonly reason: string;
    };

type TemplateBases = {
  readonly base: CatalogTemplate;
  readonly newer: { readonly catalogId: string; readonly template: CatalogTemplate } | undefined;
};

function templateKey(catalogVersionId: string, pattern: string) {
  return catalogVersionId + "/" + pattern;
}

function viewOf(
  row: ProjectTemplateRow,
  deviceCount: number,
  bases: TemplateBases | undefined,
): ProjectTemplateView {
  const latest = bases?.newer?.template;
  return {
    ...row,
    deviceCount,
    olderDeviceCount: 0,
    changes: projectTemplateChanges(bases?.base, toProjectTemplate(row)),
    latestBase:
      latest && bases
        ? { version: latest.version, changes: diffTemplates(bases.base, latest) }
        : undefined,
  };
}

const NOT_FOUND = { code: "NOT_FOUND" } as const;
const FORBIDDEN = { code: "FORBIDDEN" } as const;

function actorOf(context: TenantContext): Actor {
  return { tenantId: context.tenantId, actorId: context.userId };
}

function fromWrite(error: WriteError): ProjectTemplateServiceError {
  switch (error.code) {
    case "NOT_FOUND":
      return NOT_FOUND;
    case "VERSION_CONFLICT":
      return { code: "VERSION_CONFLICT" };
    case "DUPLICATE":
      return { code: "DUPLICATE" };
    case "INVALID_REFERENCE":
    case "CHECK_FAILED":
    case "FA-304":
      return NOT_FOUND;
    default:
      return error satisfies never;
  }
}

type ProjectAccess = { readonly project: ProjectRow; readonly role: Role };

/**
 * Projektvorlagen (FA-409 bis FA-413, ADR 0006): ableiten, ändern, bestätigen, löschen, neuere Basis übernehmen.
 * Rechte nach Projektphase; der Server prüft sie bei jedem Zugriff.
 */
@Injectable()
export class ProjectTemplateService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly templates: ProjectTemplateRepository,
    private readonly projects: ProjectRepository,
    private readonly catalog: CatalogRepository,
    private readonly b4: B4RequestRepository,
  ) {}

  private run<T>(
    context: TenantContext,
    work: (tx: TenantTx) => Promise<Result<T, ProjectTemplateServiceError>>,
  ): Promise<Result<T, ProjectTemplateServiceError>> {
    return inTenantResult(this.database.db, context.tenantId, work);
  }

  /** Rolle im Projekt; wer das Projekt nicht sieht, erfährt nicht, dass es es gibt. */
  private async access(
    tx: TenantTx,
    context: TenantContext,
    projectId: string,
  ): Promise<Result<ProjectAccess, ProjectTemplateServiceError>> {
    const project = await this.projects.find(tx, projectId);
    if (project === undefined) {
      return err(NOT_FOUND);
    }
    const role = cabinetRole(
      context.member,
      await this.projects.assignmentsForProject(tx, context.userId, projectId),
    );
    return role === undefined ? err(NOT_FOUND) : ok({ project, role });
  }

  private mayEdit(access: ProjectAccess): boolean {
    return mayEditProjectTemplates(access.role, access.project.phase, access.project.status);
  }

  /** Katalog des Projekts: gebundene Version, sonst die neueste veröffentlichte. */
  private async catalogOf(tx: TenantTx, project: ProjectRow): Promise<string | undefined> {
    if (project.catalogVersionId !== null) {
      return project.catalogVersionId;
    }
    return (await this.catalog.latestPublished(tx))?.id;
  }

  /** PR-18, FA-413 · Version und Muster sind nur innerhalb dieses Lesevorgangs zusammengefasst. */
  private async basesFor(tx: TenantTx, rows: ReadonlyArray<ProjectTemplateRow>) {
    const bases = new Map<string, TemplateBases>();
    const bound = rows.flatMap(({ id, baseCatalogVersionId, baseVersion, pattern }) =>
      baseCatalogVersionId === null || baseVersion === null
        ? []
        : [{ id, baseCatalogVersionId, baseVersion, pattern }],
    );
    if (bound.length === 0) {
      return bases;
    }
    const published = await this.catalog.latestPublished(tx);
    const requested = new Map<string, TemplateReference>();
    for (const { baseCatalogVersionId, pattern } of bound) {
      for (const catalogVersionId of [baseCatalogVersionId, published?.id]) {
        if (catalogVersionId) {
          requested.set(templateKey(catalogVersionId, pattern), { catalogVersionId, pattern });
        }
      }
    }
    const matches = await this.catalog.selectedTemplates(tx, [...requested.values()]);
    const templates = new Map(
      matches.map((t) => [templateKey(t.catalogVersionId, t.pattern), toCatalogTemplate(t)]),
    );
    for (const row of bound) {
      const base = templates.get(templateKey(row.baseCatalogVersionId, row.pattern));
      if (!base) {
        continue;
      }
      const latest = published && templates.get(templateKey(published.id, row.pattern));
      const newer =
        published && latest && latest.version > row.baseVersion
          ? { catalogId: published.id, template: latest }
          : undefined;
      bases.set(row.id, { base, newer });
    }
    return bases;
  }

  private async view(
    tx: TenantTx,
    row: ProjectTemplateRow,
    deviceCount: number,
  ): Promise<ProjectTemplateView> {
    const bases = await this.basesFor(tx, [row]);
    return viewOf(row, deviceCount, bases.get(row.id));
  }

  /**
   * Projektvorlagen, die Geräte eines Controllers nutzen, für die Prüfansicht (PR-18). Läuft in der Transaktion des
   * Aufrufers; die Rechte am Controller hat dieser schon geprüft.
   */
  async viewsFor(
    tx: TenantTx,
    devices: ReadonlyArray<{
      readonly projectTemplateId: string | null;
      readonly templateVersion: number;
    }>,
  ): Promise<ReadonlyArray<ProjectTemplateView>> {
    const used = new Map<string, Array<number>>();
    for (const device of devices) {
      if (device.projectTemplateId === null) {
        continue;
      }
      const revisions = used.get(device.projectTemplateId) ?? [];
      revisions.push(device.templateVersion);
      used.set(device.projectTemplateId, revisions);
    }
    const rows = await this.templates.findMany(tx, [...used.keys()]);
    const bases = await this.basesFor(tx, [...rows.values()]);
    const views: Array<ProjectTemplateView> = [];
    for (const row of rows.values()) {
      const revisions = used.get(row.id) ?? [];
      views.push({
        ...viewOf(row, revisions.length, bases.get(row.id)),
        olderDeviceCount: revisions.filter((revision) => revision < row.revision).length,
      });
    }
    return views.toSorted(
      (left, right) => left.pattern.localeCompare(right.pattern) || left.variant - right.variant,
    );
  }

  async list(
    context: TenantContext,
    projectId: string,
  ): Promise<Result<ProjectTemplateList, ProjectTemplateServiceError>> {
    return this.run(context, async (tx) => {
      const access = await this.access(tx, context, projectId);
      if (!access.ok) {
        return access;
      }
      const rows = await this.templates.listByProject(tx, projectId);
      const usage = await this.templates.usage(
        tx,
        rows.map((row) => row.id),
      );
      const bases = await this.basesFor(tx, rows);
      const templates = rows.map((row) => viewOf(row, usage.get(row.id) ?? 0, bases.get(row.id)));
      return ok({
        templates,
        canEdit: this.mayEdit(access.value),
        canConfirm: mayConfirmProjectTemplates(access.value.role),
      });
    });
  }

  async get(
    context: TenantContext,
    id: string,
  ): Promise<Result<ProjectTemplateView, ProjectTemplateServiceError>> {
    return this.run(context, async (tx) => {
      const row = await this.templates.find(tx, id);
      if (row === undefined) {
        return err(NOT_FOUND);
      }
      const access = await this.access(tx, context, row.projectId);
      if (!access.ok) {
        return access;
      }
      const usage = await this.templates.usage(tx, [row.id]);
      return ok(await this.view(tx, row, usage.get(row.id) ?? 0));
    });
  }

  async create(
    context: TenantContext,
    projectId: string,
    input: CreateProjectTemplate,
  ): Promise<Result<ProjectTemplateView, ProjectTemplateServiceError>> {
    return this.run(context, async (tx) => {
      const access = await this.access(tx, context, projectId);
      if (!access.ok) {
        return access;
      }
      if (!this.mayEdit(access.value)) {
        return err(FORBIDDEN);
      }
      const actor = actorOf(context);
      switch (input.kind) {
        case "variant": {
          const catalogId = await this.catalogOf(tx, access.value.project);
          if (catalogId === undefined) {
            return err({ code: "NO_CATALOG" });
          }
          const base = await this.catalog.template(tx, catalogId, input.basePattern);
          if (base === undefined) {
            return err({ code: "BASE_MISSING", pattern: input.basePattern });
          }
          const template = toCatalogTemplate(base);
          const objects = input.objects ?? template.objects;
          const checked = checkTemplateObjects(objects);
          if (!checked.ok) {
            return err({ code: "OBJECTS", error: checked.error });
          }
          const created = await this.templates.create(tx, actor, {
            projectId,
            pattern: template.pattern,
            variant: nextProjectVariant(await this.templates.variants(tx, projectId, base.pattern)),
            title: input.title ?? template.title,
            category: template.category,
            systemPart: template.systemPart,
            apparatus: template.apparatus,
            position: template.position,
            baseCatalogVersionId: catalogId,
            baseVersion: template.version,
            objects,
            b4RequestId: null,
          });
          return created.ok
            ? ok(await this.view(tx, created.value, 0))
            : err(fromWrite(created.error));
        }
        case "new": {
          const parts = parseTemplatePattern(input.pattern);
          if (!parts.ok) {
            return err(parts.error);
          }
          // Gibt es die Vorlage im Katalog, ist es kein neuer Apparat, sondern eine Variante (FA-409).
          const catalogId = await this.catalogOf(tx, access.value.project);
          if (
            catalogId !== undefined &&
            (await this.catalog.template(tx, catalogId, input.pattern)) !== undefined
          ) {
            return err({ code: "IN_CATALOG", pattern: input.pattern });
          }
          const checked = checkTemplateObjects(input.objects);
          if (!checked.ok) {
            return err({ code: "OBJECTS", error: checked.error });
          }
          // Der B4-Antrag entsteht im selben Schritt; einen offenen für dieselbe Kombination nutzt er mit (FA-411).
          const templatePart = b4RequestPart(parts.value.systemPart);
          const systemPart =
            input.b4SystemPart === undefined ? templatePart : b4RequestPart(input.b4SystemPart);
          if (!templatePart || !systemPart) {
            return err({ code: "PR-06" });
          }
          const combination = {
            plantCode: input.plantCode,
            systemPart,
            apparatus: parts.value.apparatus,
          };
          const open = await this.b4.openFor(tx, combination);
          let requestId = open?.id;
          if (requestId === undefined) {
            const request = await this.b4.create(tx, actor, {
              ...combination,
              reason: input.reason,
              fieldDeviceId: null,
            });
            if (!request.ok) {
              return err(fromWrite(request.error));
            }
            requestId = request.value.id;
          }
          const created = await this.templates.create(tx, actor, {
            projectId,
            pattern: input.pattern,
            variant: nextProjectVariant(
              await this.templates.variants(tx, projectId, input.pattern),
            ),
            title: input.title,
            category: input.category,
            ...parts.value,
            baseCatalogVersionId: null,
            baseVersion: null,
            objects: input.objects,
            b4RequestId: requestId,
          });
          return created.ok
            ? ok(await this.view(tx, created.value, 0))
            : err(fromWrite(created.error));
        }
        default:
          return input satisfies never;
      }
    });
  }

  /** Ändern erhöht die Revision; Geräte zeigen «veraltet», die Bestätigung ist wieder offen (FA-412, PR-18). */
  async update(
    context: TenantContext,
    id: string,
    input: {
      readonly version: number;
      readonly title: string;
      readonly objects: ReadonlyArray<TemplateObject>;
    },
  ): Promise<Result<ProjectTemplateView, ProjectTemplateServiceError>> {
    return this.edit(context, id, async (tx, row, deviceCount) => {
      const checked = checkTemplateObjects(input.objects);
      if (!checked.ok) {
        return err({ code: "OBJECTS", error: checked.error });
      }
      const updated = await this.templates.update(tx, actorOf(context), row, input.version, input);
      return updated.ok
        ? ok(await this.view(tx, updated.value, deviceCount))
        : err(fromWrite(updated.error));
    });
  }

  /** Neuere Basis bewusst übernehmen (FA-413): Projektänderungen bleiben. */
  async rebase(
    context: TenantContext,
    id: string,
    version: number,
  ): Promise<Result<ProjectTemplateView, ProjectTemplateServiceError>> {
    return this.edit(context, id, async (tx, row, deviceCount) => {
      const source = (await this.basesFor(tx, [row])).get(row.id);
      if (!source?.newer) {
        return err({ code: "BASE_CURRENT" });
      }
      const { catalogId, template: latest } = source.newer;
      const rebased = rebaseProjectTemplate(source.base, latest, row.objects);
      const updated = await this.templates.update(tx, actorOf(context), row, version, {
        title: row.title,
        objects: rebased.objects,
        base: { catalogVersionId: catalogId, version: latest.version },
      });
      return updated.ok
        ? ok(await this.view(tx, updated.value, deviceCount))
        : err(fromWrite(updated.error));
    });
  }

  async confirm(
    context: TenantContext,
    id: string,
    version: number,
  ): Promise<Result<ProjectTemplateView, ProjectTemplateServiceError>> {
    return this.run(context, async (tx) => {
      const row = await this.templates.find(tx, id);
      if (row === undefined) {
        return err(NOT_FOUND);
      }
      const access = await this.access(tx, context, row.projectId);
      if (!access.ok) {
        return access;
      }
      if (
        !mayConfirmProjectTemplates(access.value.role) ||
        access.value.project.status !== "open"
      ) {
        return err(FORBIDDEN);
      }
      const confirmed = await this.templates.confirm(tx, actorOf(context), row, version);
      const usage = await this.templates.usage(tx, [row.id]);
      return confirmed.ok
        ? ok(await this.view(tx, confirmed.value, usage.get(row.id) ?? 0))
        : err(fromWrite(confirmed.error));
    });
  }

  /** Löschen nur, solange kein Feldgerät die Vorlage nutzt (ADR 0006). */
  async remove(
    context: TenantContext,
    id: string,
    version: number,
  ): Promise<Result<undefined, ProjectTemplateServiceError>> {
    return this.edit(context, id, async (tx, row, deviceCount) => {
      if (deviceCount > 0) {
        return err({ code: "IN_USE", devices: deviceCount });
      }
      const removed = await this.templates.remove(tx, actorOf(context), row, version);
      if (!removed.ok && removed.error.code === "INVALID_REFERENCE") {
        // Ein Gerät ist gleichzeitig entstanden: der Fremdschlüssel hält die Vorlage fest.
        return err({ code: "IN_USE", devices: 1 });
      }
      return removed.ok ? ok(undefined) : err(fromWrite(removed.error));
    });
  }

  private async edit<T>(
    context: TenantContext,
    id: string,
    work: (
      tx: TenantTx,
      row: ProjectTemplateRow,
      deviceCount: number,
    ) => Promise<Result<T, ProjectTemplateServiceError>>,
  ): Promise<Result<T, ProjectTemplateServiceError>> {
    return this.run(context, async (tx) => {
      const row = await this.templates.find(tx, id);
      if (row === undefined) {
        return err(NOT_FOUND);
      }
      const access = await this.access(tx, context, row.projectId);
      if (!access.ok) {
        return access;
      }
      if (!this.mayEdit(access.value)) {
        return err(FORBIDDEN);
      }
      const usage = await this.templates.usage(tx, [row.id]);
      return work(tx, row, usage.get(row.id) ?? 0);
    });
  }
}
