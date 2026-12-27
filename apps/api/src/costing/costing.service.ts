import { Injectable } from "@nestjs/common";
import {
  err,
  ok,
  calculateCost,
  detailedCost,
  validProjectChanges,
  offerSupplement,
  COST_BASES,
  MAX_MONEY,
  offerDocument,
  PRICE_SHEETS,
  readPriceBook,
} from "@infralink/domain";
import type { CostBasis, Result } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantSnapshot, inTenantResult } from "../db/tenant-transactions.ts";
import { readWorkbookSheets } from "../imports/workbook.ts";
import { MaterialsRepository } from "../materials/materials.repository.ts";
import { projectAccess } from "../structure/project-access.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import { ProjectRepository } from "../structure/project.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CommercialRepository } from "./commercial.repository.ts";
import type { CostScope } from "./commercial.repository.ts";
import { PriceBookRepository } from "./price-book.repository.ts";
import { EstimateRepository } from "./estimate.repository.ts";
import { OfferRepository } from "./offer.repository.ts";
import type { PublishPrices, ReleaseOffer, SaveCost } from "./costing.schemas.ts";
export type CostError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "INVALID_ESTIMATE"
  | "INCOMPLETE"
  | { problem: string };
type Area = {
  key: CostScope;
  name: string;
  by: string;
  canWrite: boolean;
  project: { id: string; name: string };
};
const missing = err("NOT_FOUND" as const),
  conflict = err("VERSION_CONFLICT" as const),
  invalid = err("INVALID_ESTIMATE" as const);
function found<T>(value: T | null) {
  return value === null ? missing : ok(value);
}
function inserted<T>(value: T | null) {
  return value === null ? conflict : ok(value);
}

@Injectable()
export class CostingService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly projects: ProjectRepository,
    private readonly controllers: ControllerRepository,
    private readonly data: CommercialRepository,
    private readonly books: PriceBookRepository,
    private readonly estimates: EstimateRepository,
    private readonly offers: OfferRepository,
    private readonly materials: MaterialsRepository,
  ) {}
  private run<T>(
    ctx: TenantContext,
    projectId: string,
    firmId: string | null,
    work: (tx: TenantTx, area: Area) => Promise<Result<T, CostError>>,
  ) {
    const write = firmId !== null;
    const operation = async (tx: TenantTx): Promise<Result<T, CostError>> => {
      const access = await projectAccess(this.projects, tx, ctx, projectId, write);
      if (!access) {
        return missing;
      }
      const canWrite = ctx.member.companyType !== "owner" && access.canEdit;
      if (access.role === "read-only" || (write && !canWrite)) {
        return err("FORBIDDEN");
      }
      if (write && firmId !== ctx.member.companyId) {
        return conflict;
      }
      const area = await this.data.scope(tx, ctx, projectId, write);
      if (!area) {
        return err("FORBIDDEN");
      }
      return work(tx, { ...area, canWrite, project: { id: projectId, name: access.project.name } });
    };
    return write
      ? inTenantResult(this.db.db, ctx.tenantId, operation)
      : inTenantSnapshot(this.db.db, ctx.tenantId, operation);
  }
  private async counts(tx: TenantTx, key: CostScope, lock = false) {
    const cabinets = await this.projects.cabinetIds(tx, key.projectId);
    const rows = await this.controllers.statesForCabinets(
      tx,
      key.tenantId,
      cabinets,
      lock ? "update" : "read",
    );
    return this.data.counts(
      tx,
      key,
      rows.map((c) => c.id),
    );
  }
  list(ctx: TenantContext, projectId: string) {
    return this.run(ctx, projectId, null, async (tx, { key, name, canWrite, project }) => {
      const internal = !key.customer;
      return ok({
        project,
        canWrite,
        firm: internal ? { id: key.companyId, name } : null,
        counts: internal ? await this.counts(tx, key) : null,
        materials: internal ? await this.materials.versions(tx, key) : [],
        books: internal ? await this.books.history(tx, key) : [],
        estimates: internal ? await this.estimates.history(tx, key) : [],
        offers: await this.offers.history(tx, key),
        releases: internal ? await this.offers.releases(tx, key) : [],
      });
    });
  }
  book(ctx: TenantContext, projectId: string, id: string) {
    return this.run(ctx, projectId, null, async (tx, { key }) =>
      key.customer ? missing : found(await this.books.read(tx, key, id)),
    );
  }
  estimate(ctx: TenantContext, projectId: string, id: string) {
    return this.run(ctx, projectId, null, async (tx, { key }) =>
      key.customer ? missing : found(await this.estimates.read(tx, key, id)),
    );
  }
  offer(ctx: TenantContext, projectId: string, id: string) {
    return this.run(ctx, projectId, null, async (tx, { key }) =>
      found(await this.offers.read(tx, key, id)),
    );
  }
  async preview(ctx: TenantContext, projectId: string, file: Buffer) {
    const permitted = await this.run(ctx, projectId, null, async (tx, { canWrite, key }) =>
      canWrite ? ok(await this.books.latest(tx, key)) : err("FORBIDDEN" as const),
    );
    if (!permitted.ok) {
      return permitted;
    }
    const sheets = await readWorkbookSheets(file, PRICE_SHEETS);
    if (!sheets.ok) {
      return err({
        problem:
          sheets.error.code === "SHEET_MISSING"
            ? "Das Blatt «" + sheets.error.sheet + "» fehlt."
            : "Excel-Datei prüfen oder Vorlage verwenden.",
      });
    }
    const book = readPriceBook(sheets.value, permitted.value?.definition);
    return book.ok
      ? ok({ ...book.value, version: permitted.value?.version ?? 0 })
      : err({ problem: book.error });
  }
  publish(ctx: TenantContext, projectId: string, body: PublishPrices) {
    return this.run(ctx, projectId, body.firmId, async (tx, { key, by }) =>
      inserted(await this.books.append(tx, key, ctx.userId, by, body)),
    );
  }
  save(ctx: TenantContext, projectId: string, body: SaveCost) {
    return this.run(ctx, projectId, body.firmId, async (tx, { key, by, project }) => {
      const { materialId, bookId, input } = body;
      let basis: CostBasis | null = null;
      if (!validProjectChanges(input)) {
        return invalid;
      }
      if (detailedCost(input.mode)) {
        if (!materialId || !bookId || input.amounts.length) {
          return invalid;
        }
        const book = await this.books.read(tx, key, bookId);
        const totals = await this.materials.totals(tx, key, materialId);
        if (!book || !totals) {
          return missing;
        }
        const counts = await this.counts(tx, key, true);
        if (COST_BASES.some((k) => body.counts[k] !== counts[k])) {
          return conflict;
        }
        basis = { counts, book: book.definition, totals };
      } else if (
        materialId ||
        bookId ||
        input.work.length ||
        input.prices.length ||
        input.includeEstimates
      ) {
        return invalid;
      }
      const result = calculateCost(input, basis);
      if (
        !result.lines.length ||
        result.lines.some((l) => l.cents !== null && l.cents > MAX_MONEY)
      ) {
        return invalid;
      }
      const counts = basis?.counts ?? { device: 0, point: 0, function: 0 };
      return inserted(
        await this.estimates.append(
          tx,
          key,
          ctx.userId,
          by,
          project.name,
          { ...body, counts },
          result,
        ),
      );
    });
  }
  release(ctx: TenantContext, projectId: string, body: ReleaseOffer) {
    return this.run(ctx, projectId, body.firmId, async (tx, { key, name, by }) => {
      const saved = await this.estimates.read(tx, key, body.estimateId);
      if (!saved) {
        return missing;
      }
      const document = offerDocument(saved.result, body.detail);
      if (!document) {
        return err("INCOMPLETE" as const);
      }
      const base = body.baseId ? await this.offers.read(tx, key, body.baseId) : null;
      if (body.baseId && !base) {
        return missing;
      }
      const supplement = offerSupplement(
        base ? { version: base.version, title: base.title, total: base.document.total } : null,
        document.total,
      );
      return inserted(
        await this.offers.append(
          tx,
          key,
          ctx.userId,
          by,
          name,
          saved.projectName,
          body,
          document,
          supplement,
        ),
      );
    });
  }
}
