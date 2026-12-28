import type {
  CatalogCombination,
  CatalogContent,
  CatalogTemplate,
  Result,
  TemplateObject,
} from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import {
  b4Combinations,
  catalogVersions,
  designations,
  notificationClasses,
  objectDataTemplates,
  plantCodeRanges,
  stateTexts,
} from "../db/schema/index.ts";
import type { Actor } from "../structure/actor.ts";

export type CatalogVersionRow = typeof catalogVersions.$inferSelect;
export type TemplateRow = typeof objectDataTemplates.$inferSelect;

export type TemplateReference = Pick<TemplateRow, "catalogVersionId" | "pattern">;

const CHUNK = 500;

function chunks<T>(values: ReadonlyArray<T>): ReadonlyArray<ReadonlyArray<T>> {
  const result: Array<ReadonlyArray<T>> = [];
  for (let start = 0; start < values.length; start += CHUNK) {
    result.push(values.slice(start, start + CHUNK));
  }
  return result;
}

type PatternParts = Pick<CatalogTemplate, "systemPart" | "apparatus" | "position">;

/** Muster «AaaPueNN» in Anlageteil, Apparat und Position zerlegen. */
function patternParts(pattern: string): PatternParts {
  return {
    systemPart: pattern.slice(0, 3),
    apparatus: pattern.slice(3, 6),
    position: pattern.slice(6),
  };
}

export function toCatalogTemplate(row: TemplateRow): CatalogTemplate {
  return {
    pattern: row.pattern,
    title: row.title,
    version: row.templateVersion,
    category: row.category,
    objects: row.objects,
    ...patternParts(row.pattern),
  };
}

/**
 * Katalogversionen und ihr Inhalt: Vorlagen, B2, B3, B4-Bezeichnungen, Anlageart-Bereiche und Kombinationen
 * (FA-401 bis FA-404). Veröffentlichte Versionen schützt die Datenbank selbst (Trigger); geschrieben wird nur in
 * Entwürfe.
 */
export class CatalogRepository {
  async listVersions(tx: TenantTx): Promise<ReadonlyArray<CatalogVersionRow>> {
    return tx.select().from(catalogVersions).orderBy(desc(catalogVersions.number));
  }

  async findVersion(tx: TenantTx, id: string): Promise<CatalogVersionRow | undefined> {
    const [row] = await tx.select().from(catalogVersions).where(eq(catalogVersions.id, id));
    return row;
  }

  async latestPublished(tx: TenantTx): Promise<CatalogVersionRow | undefined> {
    const [row] = await tx
      .select()
      .from(catalogVersions)
      .where(eq(catalogVersions.status, "published"))
      .orderBy(desc(catalogVersions.number))
      .limit(1);
    return row;
  }

  async templates(tx: TenantTx, versionId: string): Promise<ReadonlyArray<TemplateRow>> {
    return tx
      .select()
      .from(objectDataTemplates)
      .where(eq(objectDataTemplates.catalogVersionId, versionId))
      .orderBy(asc(objectDataTemplates.pattern));
  }

  /** FA-413 · Nur die angeforderten Paare laden. Dasselbe Muster kann an mehrere Versionen gebunden sein. */
  async selectedTemplates(
    tx: TenantTx,
    selection: ReadonlyArray<TemplateReference>,
  ): Promise<ReadonlyArray<TemplateRow>> {
    if (selection.length === 0) {
      return [];
    }
    return tx.select().from(objectDataTemplates).where(sql`
      (${objectDataTemplates.catalogVersionId}, ${objectDataTemplates.pattern}) in (
        select "catalogVersionId", pattern from jsonb_to_recordset(${JSON.stringify(selection)}::jsonb)
        as requested("catalogVersionId" uuid, pattern text)
      )
    `);
  }

  async template(
    tx: TenantTx,
    versionId: string,
    pattern: string,
  ): Promise<TemplateRow | undefined> {
    const [row] = await tx
      .select()
      .from(objectDataTemplates)
      .where(
        and(
          eq(objectDataTemplates.catalogVersionId, versionId),
          eq(objectDataTemplates.pattern, pattern),
        ),
      );
    return row;
  }

  async classes(tx: TenantTx, versionId: string) {
    return tx
      .select()
      .from(notificationClasses)
      .where(eq(notificationClasses.catalogVersionId, versionId))
      .orderBy(asc(notificationClasses.number));
  }

  async content(tx: TenantTx, versionId: string): Promise<CatalogContent> {
    const [templates, states, classes, names, ranges, combinations] = [
      await this.templates(tx, versionId),
      await tx
        .select()
        .from(stateTexts)
        .where(eq(stateTexts.catalogVersionId, versionId))
        .orderBy(asc(stateTexts.reference)),
      await this.classes(tx, versionId),
      await tx
        .select()
        .from(designations)
        .where(eq(designations.catalogVersionId, versionId))
        .orderBy(asc(designations.code)),
      await tx
        .select()
        .from(plantCodeRanges)
        .where(eq(plantCodeRanges.catalogVersionId, versionId))
        .orderBy(asc(plantCodeRanges.fromCode)),
      await tx
        .select()
        .from(b4Combinations)
        .where(eq(b4Combinations.catalogVersionId, versionId))
        .orderBy(
          asc(b4Combinations.fromCode),
          asc(b4Combinations.systemPart),
          asc(b4Combinations.apparatus),
        ),
    ];
    return {
      templates: templates.map(toCatalogTemplate),
      stateTexts: states.map((row) => ({ reference: row.reference, text: row.text })),
      notificationClasses: classes.map((row) => ({
        number: row.number,
        name: row.name,
        category: row.category,
      })),
      systemParts: names
        .filter((row) => row.kind === "system-part")
        .map((row) => ({ code: row.code, name: row.name })),
      apparatus: names
        .filter((row) => row.kind === "apparatus")
        .map((row) => ({ code: row.code, name: row.name })),
      plantCodeRanges: ranges.map((row) => ({
        from: row.fromCode,
        to: row.toCode,
        name: row.name,
      })),
      combinations: combinations.map((row) => ({
        plantCodeRange: { from: row.fromCode, to: row.toCode },
        systemPart: row.systemPart,
        apparatus: row.apparatus,
        status: row.status,
        origin: row.origin,
      })),
    };
  }

  /** Höchste Vorlagenversion pro Muster über alle veröffentlichten Versionen (für zurückkehrende Muster, FA-405). */
  async templateVersionHistory(tx: TenantTx): Promise<ReadonlyMap<string, number>> {
    const rows = await tx
      .select({
        pattern: objectDataTemplates.pattern,
        version: sql<number>`max(${objectDataTemplates.templateVersion})`,
      })
      .from(objectDataTemplates)
      .innerJoin(catalogVersions, eq(catalogVersions.id, objectDataTemplates.catalogVersionId))
      .where(eq(catalogVersions.status, "published"))
      .groupBy(objectDataTemplates.pattern);
    return new Map(rows.map((row) => [row.pattern, Number(row.version)]));
  }

  /** Offene Entwürfe, die auf der angegebenen veröffentlichten Version beruhen. */
  async draftsOn(tx: TenantTx, baseNumber: number): Promise<ReadonlyArray<CatalogVersionRow>> {
    return tx
      .select()
      .from(catalogVersions)
      .where(and(eq(catalogVersions.status, "draft"), eq(catalogVersions.baseNumber, baseNumber)));
  }

  /**
   * Inhalt eines Entwurfs ändern: erst den Entwurf selbst hochzählen (optimistische Sperre über den ganzen Inhalt),
   * damit niemand Änderungen veröffentlicht, die er nicht gesehen hat.
   */
  async touchDraft(
    tx: TenantTx,
    version: CatalogVersionRow,
    expectedVersion: number,
    baseNumber?: number,
  ): Promise<Result<CatalogVersionRow, WriteError>> {
    const [row] = await tx
      .update(catalogVersions)
      .set({
        version: sql`${catalogVersions.version} + 1`,
        updatedAt: sql`now()`,
        baseNumber: baseNumber ?? version.baseNumber,
      })
      .where(
        and(
          eq(catalogVersions.id, version.id),
          eq(catalogVersions.version, expectedVersion),
          eq(catalogVersions.status, "draft"),
        ),
      )
      .returning();
    return row === undefined ? err({ code: "VERSION_CONFLICT" }) : ok(row);
  }

  /** Katalogänderungen eines Mandanten nacheinander: Nummern und Vorlagenversionen sind sonst nicht eindeutig. */
  async lock(tx: TenantTx): Promise<void> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(current_setting('app.tenant_id', true) || ':catalog'))`,
    );
  }

  private async nextNumber(tx: TenantTx): Promise<number> {
    const [highest] = await tx
      .select({ number: sql<number>`coalesce(max(${catalogVersions.number}), 0)` })
      .from(catalogVersions);
    return Number(highest?.number ?? 0) + 1;
  }

  /**
   * Neuer Entwurf mit vollständigem Inhalt (FA-402). Er merkt sich, auf welcher veröffentlichten Version er beruht;
   * seine endgültige Nummer erhält er beim Veröffentlichen.
   */
  async createDraft(
    tx: TenantTx,
    actor: Actor,
    label: string,
    content: CatalogContent,
    baseNumber: number | undefined,
  ): Promise<Result<CatalogVersionRow, WriteError>> {
    const number = await this.nextNumber(tx);
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(catalogVersions)
        .values({ tenantId: actor.tenantId, number, label, baseNumber: baseNumber ?? null })
        .returning(),
    );
    if (!inserted.ok) {
      return inserted;
    }
    const [version] = inserted.value;
    if (version === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    const written = await guarded(tx, (savepoint) =>
      this.writeContent(savepoint, actor.tenantId, version.id, content),
    );
    if (!written.ok) {
      return written;
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "catalog_version",
      entityId: version.id,
      operation: "create",
      version: version.version,
      oldValues: undefined,
      newValues: {
        number: version.number,
        label: version.label,
        templates: content.templates.length,
      },
    });
    return ok(version);
  }

  private async writeContent(
    tx: TenantTx,
    tenantId: string,
    catalogVersionId: string,
    content: CatalogContent,
  ): Promise<void> {
    const base = { tenantId, catalogVersionId };
    for (const chunk of chunks(content.templates)) {
      await tx.insert(objectDataTemplates).values(
        chunk.map((template) => ({
          ...base,
          pattern: template.pattern,
          title: template.title,
          category: template.category,
          templateVersion: template.version,
          objects: template.objects,
        })),
      );
    }
    for (const chunk of chunks(content.stateTexts)) {
      await tx
        .insert(stateTexts)
        .values(chunk.map((entry) => ({ ...base, reference: entry.reference, text: entry.text })));
    }
    for (const chunk of chunks(content.notificationClasses)) {
      await tx.insert(notificationClasses).values(
        chunk.map((entry) => ({
          ...base,
          number: entry.number,
          name: entry.name,
          category: entry.category,
        })),
      );
    }
    const names = [
      ...content.systemParts.map((entry) => ({
        ...base,
        kind: "system-part" as const,
        code: entry.code,
        name: entry.name,
      })),
      ...content.apparatus.map((entry) => ({
        ...base,
        kind: "apparatus" as const,
        code: entry.code,
        name: entry.name,
      })),
    ];
    for (const chunk of chunks(names)) {
      await tx.insert(designations).values([...chunk]);
    }
    for (const chunk of chunks(content.plantCodeRanges)) {
      await tx.insert(plantCodeRanges).values(
        chunk.map((entry) => ({
          ...base,
          fromCode: entry.from,
          toCode: entry.to,
          name: entry.name,
        })),
      );
    }
    for (const chunk of chunks(content.combinations)) {
      await tx.insert(b4Combinations).values(
        chunk.map((entry) => ({
          ...base,
          fromCode: entry.plantCodeRange.from,
          toCode: entry.plantCodeRange.to,
          systemPart: entry.systemPart,
          apparatus: entry.apparatus,
          status: entry.status,
          origin: entry.origin,
        })),
      );
    }
  }

  /**
   * Veröffentlichen (FA-403): Vorlagenversionen werden gegen die zuletzt veröffentlichte Version gesetzt, danach ist
   * die Version unveränderlich.
   */
  async publish(
    tx: TenantTx,
    actor: Actor,
    version: CatalogVersionRow,
    expectedVersion: number,
    templateVersions: ReadonlyMap<string, number>,
  ): Promise<Result<CatalogVersionRow, WriteError>> {
    if (version.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    for (const [pattern, templateVersion] of templateVersions) {
      await tx
        .update(objectDataTemplates)
        .set({ templateVersion })
        .where(
          and(
            eq(objectDataTemplates.catalogVersionId, version.id),
            eq(objectDataTemplates.pattern, pattern),
          ),
        );
    }
    // Die Nummer zählt in der Reihenfolge der Veröffentlichung: die neueste veröffentlichte hat die höchste.
    const number = await this.nextNumber(tx);
    const [row] = await tx
      .update(catalogVersions)
      .set({
        status: "published",
        number,
        publishedAt: sql`now()`,
        version: sql`${catalogVersions.version} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(catalogVersions.id, version.id), eq(catalogVersions.version, expectedVersion)))
      .returning();
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "catalog_version",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: { status: "draft", number: version.number },
      newValues: { status: "published", number: row.number },
    });
    return ok(row);
  }

  async deleteDraft(
    tx: TenantTx,
    actor: Actor,
    version: CatalogVersionRow,
  ): Promise<Result<undefined, WriteError>> {
    const deleted = await guarded(tx, (savepoint) =>
      savepoint
        .delete(catalogVersions)
        .where(eq(catalogVersions.id, version.id))
        .returning({ id: catalogVersions.id }),
    );
    if (!deleted.ok) {
      return deleted;
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "catalog_version",
      entityId: version.id,
      operation: "delete",
      version: version.version,
      oldValues: { number: version.number, label: version.label },
      newValues: undefined,
    });
    return ok(undefined);
  }

  /** Vorlage in einem Entwurf ändern oder anlegen (FA-401, FA-408). */
  async saveTemplate(
    tx: TenantTx,
    actor: Actor,
    version: CatalogVersionRow,
    values: {
      readonly pattern: string;
      readonly title: string;
      readonly category: string;
      readonly objects: ReadonlyArray<TemplateObject>;
    },
  ): Promise<Result<TemplateRow, WriteError>> {
    const before = await this.template(tx, version.id, values.pattern);
    const written = await guarded(tx, (savepoint) =>
      before === undefined
        ? savepoint
            .insert(objectDataTemplates)
            .values({
              tenantId: actor.tenantId,
              catalogVersionId: version.id,
              pattern: values.pattern,
              title: values.title,
              category: values.category,
              templateVersion: 1,
              objects: values.objects,
            })
            .returning()
        : savepoint
            .update(objectDataTemplates)
            .set({
              title: values.title,
              category: values.category,
              objects: values.objects,
              version: sql`${objectDataTemplates.version} + 1`,
              updatedAt: sql`now()`,
            })
            .where(eq(objectDataTemplates.id, before.id))
            .returning(),
    );
    if (!written.ok) {
      return written;
    }
    const [row] = written.value;
    if (row === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "object_data_template",
      entityId: row.id,
      operation: before === undefined ? "create" : "update",
      version: row.version,
      oldValues:
        before === undefined
          ? undefined
          : {
              title: before.title,
              category: before.category,
              objects: String(before.objects.length),
            },
      newValues: { title: row.title, category: row.category, objects: String(row.objects.length) },
    });
    return ok(row);
  }

  /** B4-Eintrag im Entwurf auslaufend setzen oder wieder aktivieren (FA-404). */
  async setCombinationStatus(
    tx: TenantTx,
    actor: Actor,
    version: CatalogVersionRow,
    combination: CatalogCombination,
    status: "active" | "retiring",
  ): Promise<Result<undefined, WriteError>> {
    const updated = await guarded(tx, (savepoint) =>
      savepoint
        .update(b4Combinations)
        .set({ status, version: sql`${b4Combinations.version} + 1`, updatedAt: sql`now()` })
        .where(
          and(
            eq(b4Combinations.catalogVersionId, version.id),
            eq(b4Combinations.fromCode, combination.plantCodeRange.from),
            eq(b4Combinations.toCode, combination.plantCodeRange.to),
            eq(b4Combinations.systemPart, combination.systemPart),
            eq(b4Combinations.apparatus, combination.apparatus),
          ),
        )
        .returning({ id: b4Combinations.id }),
    );
    if (!written(updated)) {
      return updated.ok ? err({ code: "NOT_FOUND" }) : updated;
    }
    await recordChange(tx, {
      visibility: { kind: "tenant" },
      ...actor,
      entity: "b4_combination",
      operation: "bulk-update",
      scope: {
        catalogVersionId: version.id,
        combination: `${combination.plantCodeRange.from}-${combination.plantCodeRange.to} ${combination.systemPart}${combination.apparatus}`,
      },
      oldValues: undefined,
      newValues: { status },
    });
    return ok(undefined);
  }

  /** Kombination in eine Version aufnehmen (B4-Antrag freigegeben, FA-407); vorhanden wird sie aktiv. */
  async addCombination(
    tx: TenantTx,
    tenantId: string,
    versionId: string,
    combination: CatalogCombination,
  ): Promise<Result<undefined, WriteError>> {
    const written = await guarded(tx, (savepoint) =>
      savepoint
        .insert(b4Combinations)
        .values({
          tenantId,
          catalogVersionId: versionId,
          fromCode: combination.plantCodeRange.from,
          toCode: combination.plantCodeRange.to,
          systemPart: combination.systemPart,
          apparatus: combination.apparatus,
          status: "active",
          origin: "request",
        })
        .onConflictDoUpdate({
          target: [
            b4Combinations.tenantId,
            b4Combinations.catalogVersionId,
            b4Combinations.fromCode,
            b4Combinations.toCode,
            b4Combinations.systemPart,
            b4Combinations.apparatus,
          ],
          set: { status: "active" },
        }),
    );
    return written.ok ? ok(undefined) : written;
  }
}

function written(result: Result<ReadonlyArray<unknown>, WriteError>): boolean {
  return result.ok && result.value.length > 0;
}
