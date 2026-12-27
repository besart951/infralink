import { createHash } from "node:crypto";
import { sheetPage } from "../http/sheet-page.ts";
import type { SheetSelection } from "../http/sheet-page.ts";
import {
  canManageCatalog,
  materialSheets,
  err,
  ok,
  materialTargets,
  staleMaterialSources,
  materialTakeoff,
  projectDeviceName,
  validArticle,
  hasNewerArticle,
} from "@infralink/domain";
import type { Article, Result } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import { inTenantSnapshot, inTenantResult } from "../db/tenant-transactions.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import { projectAccess } from "../structure/project-access.ts";
import { planRevision, SchematicRepository } from "../schematics/schematic.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { ArticleRepository } from "./article.repository.ts";
import { MaterialsRepository } from "./materials.repository.ts";
import type { MaterialReport, MaterialScope } from "./materials.repository.ts";
import type { PublishArticle, SaveMaterial } from "./materials.schemas.ts";
export type MaterialsError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "INVALID_REPORT"
  | "STALE_TARGET";

@Injectable()
export class MaterialsService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly data: MaterialsRepository,
    private readonly library: ArticleRepository,
    private readonly names: ObjectNameRepository,
    private readonly projects: ProjectRepository,
    private readonly plans: SchematicRepository,
  ) {}
  private async sources(tx: TenantTx, key: MaterialScope, lock = false) {
    const { tenantId, projectId } = key;
    const plans = await this.plans.active(tx, tenantId, projectId, lock);
    const modules = await this.data.modules(tx, key, lock);
    const devices = await this.plans.equipment(tx, tenantId, projectId, undefined, lock);
    const scheme = await this.names.namingScheme(tx, tenantId);
    const equipment = devices.map((d) => ({
      id: d.id,
      kind: "device" as const,
      version: d.version,
      controllerId: d.controllerId,
      label:
        projectDeviceName(d, scheme) ||
        ["Gerätename offen", d.systemPart, d.apparatus, d.position, d.id].join(" · "),
    }));
    return materialTargets(
      [...equipment, ...modules],
      plans.map((p) => {
        const h = planRevision(p);
        return {
          id: p.id,
          version: p.version,
          label: [h.number, h.title, h.index].filter(Boolean).join(" · "),
          positions: p.drawing.positions.map((pos, i) => ({
            id: pos.id,
            label: ["S. " + pos.page, "Pos. " + (i + 1), pos.bmk, pos.label]
              .filter(Boolean)
              .join(" · "),
          })),
          linked: p.links.map((l) => l.positionId),
        };
      }),
    );
  }
  list(ctx: TenantContext, projectId: string, offset: number, brief: boolean) {
    const { tenantId } = ctx,
      key = { tenantId, projectId };
    return inTenantSnapshot(this.db.db, tenantId, async (tx) => {
      const access = await projectAccess(this.projects, tx, ctx, projectId);
      if (!access) {
        return err("NOT_FOUND" as const);
      }
      const { canEdit, canReadHistory, project } = access;
      const open = project.status === "open";
      const report = await this.data.report(tx, key);
      const history = canReadHistory ? await this.data.history(tx, key) : [];
      const current =
        open && (!brief || report?.lines.some((l) => l.source)) ? await this.sources(tx, key) : [];
      const sources = brief ? [] : current;
      const stale = report && open ? staleMaterialSources(report.lines, current) : 0;
      const articles = brief ? [] : await this.library.articles(tx, tenantId, canReadHistory);
      const lines = brief ? [] : (report?.lines ?? []);
      const totals = brief ? [] : (report?.totals ?? []);
      const permissions = {
        project: { id: projectId, name: project.name },
        canEdit,
        canPublish: open && canManageCatalog(ctx.member),
      };
      // Freigaben und Auszüge sind unveränderlich. Erkenne Namens-, Rollen- und Quellenwechsel zwischen Seiten.
      const snapshot = createHash("sha256")
        .update(
          JSON.stringify([
            permissions,
            report?.id,
            history,
            sources,
            articles.map((a) => [a.id, a.approvedBy]),
          ]),
        )
        .digest("hex");
      const end = offset + 200;
      const next =
        Math.max(sources.length, articles.length, lines.length, totals.length, history.length) > end
          ? end
          : null;
      return ok({
        ...permissions,
        stale,
        snapshot,
        next,
        sources: sources.slice(offset, end),
        articles: articles.slice(offset, end),
        history: history.slice(offset, end),
        report: report
          ? { ...report, lines: lines.slice(offset, end), totals: totals.slice(offset, end) }
          : null,
      });
    });
  }

  preview(
    ctx: TenantContext,
    projectId: string,
    selection: SheetSelection & { version?: number; before?: number },
  ) {
    const { tenantId } = ctx,
      key = { tenantId, projectId };
    return inTenantSnapshot(this.db.db, tenantId, async (tx) => {
      const access = await projectAccess(this.projects, tx, ctx, projectId);
      if (!access) {
        return err("NOT_FOUND" as const);
      }
      if ((selection.version || selection.before) && !access.canReadHistory) {
        return err("FORBIDDEN" as const);
      }
      const report = await this.data.report(tx, key, selection.version);
      if (!report) {
        return err("NOT_FOUND" as const);
      }
      const before = selection.before ? await this.data.report(tx, key, selection.before) : null;
      if (selection.before && (!before || before.version >= report.version)) {
        return err("NOT_FOUND" as const);
      }
      const articles = await this.library.articles(tx, tenantId);
      const sheets = materialSheets(report, articles, before).map((s) =>
        sheetPage(
          {
            name: s.name,
            columns: s.columns,
            rows: s.rows.map((values, i) => ({
              id: String(i),
              label: String(values[0] ?? ""),
              values,
            })),
          },
          selection,
        ),
      );
      return ok({
        report: { id: report.id, name: report.name, version: report.version },
        before: before?.version ?? null,
        sheets,
      });
    });
  }
  history(
    ctx: TenantContext,
    projectId: string,
    version: number,
  ): Promise<Result<MaterialReport, MaterialsError>> {
    const { tenantId } = ctx;
    return inTenantSnapshot(this.db.db, tenantId, async (tx) => {
      const access = await projectAccess(this.projects, tx, ctx, projectId);
      if (!access) {
        return err("NOT_FOUND" as const);
      }
      if (!access.canReadHistory) {
        return err("FORBIDDEN" as const);
      }
      const report = await this.data.report(tx, { tenantId, projectId }, version);
      return report ? ok(report) : err("NOT_FOUND" as const);
    });
  }
  publish(ctx: TenantContext, projectId: string, input: PublishArticle) {
    return inTenantResult<Article, MaterialsError>(this.db.db, ctx.tenantId, async (tx) => {
      const access = await projectAccess(this.projects, tx, ctx, projectId, true);
      if (!access) {
        return err("NOT_FOUND");
      }
      if (!canManageCatalog(ctx.member) || access.project.status !== "open") {
        return err("FORBIDDEN");
      }
      const { previousId, definition } = input;
      const articles = await this.library.articles(tx, ctx.tenantId);
      const old = articles.find((a) => a.id === previousId);
      if (
        previousId &&
        (!old ||
          old.definition.manufacturer !== definition.manufacturer ||
          old.definition.number !== definition.number)
      ) {
        return err("NOT_FOUND");
      }
      if (old && hasNewerArticle(articles, old)) {
        return err("VERSION_CONFLICT");
      }
      if (!validArticle(definition, articles, old?.familyId)) {
        return err("INVALID_REPORT");
      }
      const result = await this.library.publish(tx, ctx, definition, old);
      return result ? ok(result) : err("VERSION_CONFLICT");
    });
  }
  save(ctx: TenantContext, projectId: string, input: SaveMaterial) {
    const { tenantId } = ctx,
      key = { tenantId, projectId };
    return inTenantResult<MaterialReport, MaterialsError>(this.db.db, tenantId, async (tx) => {
      const access = await projectAccess(this.projects, tx, ctx, projectId, true);
      if (!access) {
        return err("NOT_FOUND");
      }
      if (!access.canEdit) {
        return err("FORBIDDEN");
      }
      const previous = await this.data.report(tx, key);
      if ((previous?.version ?? 0) !== input.version) {
        return err("VERSION_CONFLICT");
      }
      const catalog = await this.library.articles(tx, tenantId);
      // Nur Fachwerte einfrieren. Autorennamen brauchen das aktuelle Historierecht.
      const articles = catalog.map(({ id, familyId, version, definition }) => ({
        id,
        familyId,
        version,
        definition,
      }));
      const { issues, totals } = materialTakeoff(
        input.lines,
        articles,
        await this.sources(tx, key, true),
      );
      if (issues.some((e) => e.code === "SOURCE")) {
        return err("STALE_TARGET");
      }
      if (issues.length) {
        return err("INVALID_REPORT");
      }
      const report = await this.data.append(tx, key, ctx.userId, previous, {
        ...input,
        version: input.version + 1,
        projectName: access.project.name,
        totals,
      });
      return report ? ok(report) : err("VERSION_CONFLICT");
    });
  }
}
