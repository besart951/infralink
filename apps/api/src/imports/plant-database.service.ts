import type { ImportError, ImportPlan, Result } from "@infralink/domain";
import {
  canEditMasterData,
  err,
  groupPlantDatabase,
  ok,
  planPlantDatabaseImport,
  readPlantDatabase,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantTransaction } from "../db/tenant-transactions.ts";
import { ObjectNameRepository } from "../structure/object-names.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { PlantDatabaseImportRepository } from "./plant-database.repository.ts";
import type { AppliedImport } from "./plant-database.repository.ts";
import { readWorkbookSheet } from "./workbook.ts";

/** Blatt der Anlagedatenbank (Pflichtenheft 6.1). */
const PLANT_DATABASE_SHEET = "Anlagen aktiv";

export type ImportFailure =
  | { readonly code: "FORBIDDEN" }
  | { readonly code: "NOT_A_WORKBOOK" }
  | { readonly code: "SHEET_MISSING"; readonly sheet: string }
  | { readonly code: "COLUMNS_MISSING"; readonly missing: ReadonlyArray<string> };

export type ImportReport = {
  readonly plan: ImportPlan;
  /** Lesefehler und Konflikte mit Zeilennummer. */
  readonly errors: ReadonlyArray<ImportError>;
  readonly applied: AppliedImport | undefined;
};

/**
 * Import der Anlagedatenbank mit Prüfbericht vor der Übernahme (FA-202, Pflichtenheft 6). Vorschau und Übernahme
 * rechnen denselben Plan aus derselben Datei; die Übernahme schreibt ihn in einer Transaktion.
 */
@Injectable()
export class PlantDatabaseService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly imports: PlantDatabaseImportRepository,
    private readonly names: ObjectNameRepository,
  ) {}

  async run(
    context: TenantContext,
    file: Buffer,
    apply: boolean,
  ): Promise<Result<ImportReport, ImportFailure>> {
    if (!canEditMasterData(context.member)) {
      return err({ code: "FORBIDDEN" });
    }
    const table = await readWorkbookSheet(file, PLANT_DATABASE_SHEET);
    if (!table.ok) {
      return table;
    }
    const rows = readPlantDatabase(table.value);
    if (!rows.ok) {
      return rows;
    }
    const grouped = groupPlantDatabase(rows.value);
    return inTenantTransaction(this.database.db, context.tenantId, async (tx) => {
      const existing = await this.imports.existing(tx);
      const plan = planPlantDatabaseImport(grouped.cabinets, existing);
      const errors = [...grouped.errors, ...plan.errors].sort(
        (left, right) => left.row - right.row,
      );
      if (!apply) {
        return ok({ plan, errors, applied: undefined });
      }
      const actor = { tenantId: context.tenantId, actorId: context.userId };
      const applied = await this.imports.apply(tx, actor, plan, existing);
      // Ein neuer IWS-Code am Schaltschrank benennt dessen gespeicherte Objekte um (FA-201).
      for (const entry of plan.cabinets) {
        if (
          entry.action === "update" &&
          entry.changes.includes("iwsCode") &&
          entry.cabinet.iws !== undefined
        ) {
          await this.names.renameForCabinet(tx, actor, entry.id, { iws: entry.cabinet.iws });
        }
      }
      return ok({ plan, errors, applied });
    });
  }
}
