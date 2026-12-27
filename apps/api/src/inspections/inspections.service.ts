import { err, ok, inspectionPlan } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantSnapshot, inTenantResult } from "../db/tenant-transactions.ts";
import { HandoversRepository } from "../handovers/handovers.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { InspectionAccess } from "./inspection-access.ts";
import { InspectionsRepository } from "./inspections.repository.ts";
import { inspectionSource } from "./inspections.schemas.ts";
import { prepareAnswers } from "./inspection-photo.ts";
import type { Selection, SaveInspection } from "./inspections.schemas.ts";

export type InspectionError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "INVALID_INPUT"
  | "INVALID_PHOTO";
@Injectable()
export class InspectionsService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly data: InspectionsRepository,
    private readonly handovers: HandoversRepository,
    private readonly access: InspectionAccess,
  ) {}
  sources(ctx: TenantContext, id: string) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const context = await this.access.context(tx, ctx, id, false);
      if (!context.ok) {
        return context;
      }
      const { canPrepare, history } = context.value;
      return ok({ canPrepare, history: history.map((h) => inspectionSource.parse(h)) });
    });
  }
  list(ctx: TenantContext, id: string, sourceId: string, options: Selection) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const selected = await this.access.select(tx, ctx, id, sourceId, false);
      if (!selected.ok) {
        return selected;
      }
      const { source, key, editable } = selected.value;
      const archive = await this.handovers.read(tx, key, source.version);
      if (!archive) {
        return err("NOT_FOUND" as const);
      }
      const log = await this.data.log(tx, key);
      const version = options.version ?? log.version;
      if (version > log.version) {
        return err("NOT_FOUND" as const);
      }
      const entries = log.entries.filter((r) => r.version <= version);
      const page = inspectionPlan(archive.sheets).page(
        entries,
        options.file ? { file: true } : options,
      );
      const visible = new Set([...page.rows.map((r) => r.key), ...options.watch.split(",")]);
      return ok({
        source: inspectionSource.parse(archive),
        editable: editable && options.version === undefined && !options.file,
        version,
        versions: options.file ? log.versions.filter((r) => r.version <= version) : log.versions,
        ...page,
        entries: options.file ? entries : entries.filter((r) => visible.has(r.key)),
      });
    });
  }
  async save(ctx: TenantContext, id: string, sourceId: string, body: SaveInspection) {
    if (body.changes.some((c) => c.jpeg !== null)) {
      const check = await inTenantSnapshot(this.db.db, ctx.tenantId, (tx) =>
        this.access.select(tx, ctx, id, sourceId, false),
      );
      if (!check.ok) {
        return check;
      }
      if (!check.value.editable) {
        return err("FORBIDDEN" as const);
      }
    }
    // Die Fotoaufbereitung hält keine Sperren. Im Schreibvorgang alle Rechte erneut prüfen.
    const prepared = await prepareAnswers(body);
    if (!prepared) {
      return err("INVALID_PHOTO" as const);
    }
    type Saved = NonNullable<Awaited<ReturnType<InspectionsRepository["append"]>>>;
    return inTenantResult<Saved, InspectionError>(this.db.db, ctx.tenantId, async (tx) => {
      const selected = await this.access.select(tx, ctx, id, sourceId, true);
      if (!selected.ok) {
        return selected;
      }
      const { key, source, cabinetId, author } = selected.value;
      const archive = await this.handovers.read(tx, key, source.version);
      if (!archive) {
        return err("NOT_FOUND");
      }
      const plan = inspectionPlan(archive.sheets);
      if (body.changes.some((c) => !plan.item(c.key))) {
        return err("INVALID_INPUT");
      }
      const log = await this.data.log(tx, key);
      const latest = new Map(log.entries.map((entry) => [entry.key, entry.version]));
      if (body.changes.some((c) => (latest.get(c.key) ?? 0) !== c.previous)) {
        return err("VERSION_CONFLICT");
      }
      const saved = await this.data.append(
        tx,
        key,
        cabinetId,
        author,
        ctx.userId,
        log.version + 1,
        prepared.answers,
        prepared.images,
      );
      return saved ? ok(saved) : err("VERSION_CONFLICT");
    });
  }
  photo(ctx: TenantContext, id: string, sourceId: string, photoId: string) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const selected = await this.access.select(tx, ctx, id, sourceId, false);
      if (!selected.ok) {
        return selected;
      }
      const jpeg = await this.data.photo(tx, selected.value.key, photoId);
      return jpeg ? ok({ jpeg }) : err("NOT_FOUND" as const);
    });
  }
}
