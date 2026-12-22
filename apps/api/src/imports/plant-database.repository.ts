import type { ExistingStructure, ImportPlan, IwsCode } from "@infralink/domain";
import { cabinetLabel } from "@infralink/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import {
  buildingGroupIwsCodes,
  buildingGroups,
  controlCabinets,
  iwsCodes,
  plants,
} from "../db/schema/index.ts";
import type { Actor } from "../structure/actor.ts";

export type AppliedImport = {
  readonly groups: number;
  readonly iwsCodes: number;
  readonly cabinetsCreated: number;
  readonly cabinetsUpdated: number;
  readonly plantsCreated: number;
  readonly plantsUpdated: number;
};

type ImportSnapshot = Omit<ExistingStructure, "cabinets" | "plants"> & {
  readonly cabinets: ReadonlyArray<typeof controlCabinets.$inferSelect>;
  readonly plants: ReadonlyArray<typeof plants.$inferSelect>;
};

const CHUNK = 500;

function chunks<T>(values: ReadonlyArray<T>): ReadonlyArray<ReadonlyArray<T>> {
  const result: Array<ReadonlyArray<T>> = [];
  for (let start = 0; start < values.length; start += CHUNK) {
    result.push(values.slice(start, start + CHUNK));
  }
  return result;
}

function iwsKey(iws: IwsCode): string {
  return `${iws.letter}${iws.number}`;
}

/**
 * Bestand lesen und einen geplanten Import der Anlagedatenbank schreiben (FA-202, Pflichtenheft 6.1).
 * Tausende Zeilen in einer Transaktion: geschrieben wird in Blöcken, protokolliert als ein Massenereignis.
 */
export class PlantDatabaseImportRepository {
  async existing(tx: TenantTx): Promise<ImportSnapshot> {
    const [groups, codes, links, cabinets, plantRows] = [
      await tx
        .select({ id: buildingGroups.id, number: buildingGroups.number })
        .from(buildingGroups),
      await tx
        .select({ id: iwsCodes.id, letter: iwsCodes.letter, number: iwsCodes.number })
        .from(iwsCodes),
      await tx
        .select({
          buildingGroupId: buildingGroupIwsCodes.buildingGroupId,
          iwsCodeId: buildingGroupIwsCodes.iwsCodeId,
        })
        .from(buildingGroupIwsCodes),
      await tx.select().from(controlCabinets),
      await tx.select().from(plants),
    ];
    return { groups, iwsCodes: codes, links, cabinets, plants: plantRows };
  }

  /** FA-202, FA-204. Veraltete Nummern dürfen nie zum neuen Ziel eines Imports werden.
   * Nur die betroffenen Schränke und Anlagen sperren. Die Sperren bleiben bis zum Commit. */
  private async lockTargets(
    tx: TenantTx,
    tenantId: string,
    plan: ImportPlan,
    existing: ImportSnapshot,
  ): Promise<boolean> {
    const parents = new Set(
      plan.plants.flatMap((row) =>
        row.action === "create" || row.action === "update" ? [row.cabinet] : [],
      ),
    );
    const cabinetIds = plan.cabinets.flatMap((row) =>
      row.action === "update" ||
      (row.action === "unchanged" && parents.has(cabinetLabel(row.cabinet)))
        ? [row.id]
        : [],
    );
    if (cabinetIds.length > 0) {
      const original = new Map(existing.cabinets.map((c) => [c.id, c]));
      const locked = await tx
        .select({
          id: controlCabinets.id,
          first: controlCabinets.firstPlant,
          suffix: controlCabinets.suffix,
          version: controlCabinets.version,
        })
        .from(controlCabinets)
        .where(and(eq(controlCabinets.tenantId, tenantId), inArray(controlCabinets.id, cabinetIds)))
        .orderBy(controlCabinets.id)
        .for("update");
      if (
        locked.length !== cabinetIds.length ||
        locked.some((row) => {
          const before = original.get(row.id);
          return (
            !before ||
            before.firstPlant !== row.first ||
            before.suffix !== row.suffix ||
            before.version !== row.version
          );
        })
      ) {
        return false;
      }
    }
    const plantIds = plan.plants.flatMap((row) =>
      row.action === "update" && row.id ? [row.id] : [],
    );
    if (plantIds.length === 0) {
      return true;
    }
    const original = new Map(existing.plants.map((row) => [row.id, row]));
    const locked = await tx
      .select({
        id: plants.id,
        code: plants.code,
        cabinetId: plants.controlCabinetId,
        version: plants.version,
      })
      .from(plants)
      .where(and(eq(plants.tenantId, tenantId), inArray(plants.id, plantIds)))
      .orderBy(plants.id)
      .for("update");
    return (
      locked.length === plantIds.length &&
      locked.every((row) => {
        const before = original.get(row.id);
        return (
          before?.code === row.code &&
          before.controlCabinetId === row.cabinetId &&
          before.version === row.version
        );
      })
    );
  }

  async apply(
    tx: TenantTx,
    actor: Actor,
    plan: ImportPlan,
    existing: ImportSnapshot,
  ): Promise<AppliedImport | undefined> {
    const tenantId = actor.tenantId;
    if (!(await this.lockTargets(tx, tenantId, plan, existing))) {
      return undefined;
    }
    const groupIds = new Map(existing.groups.map((group) => [group.number, group.id]));
    if (plan.newGroups.length > 0) {
      const created = await tx
        .insert(buildingGroups)
        .values(
          plan.newGroups.map((number) => ({ tenantId, number, name: `Gebäudegruppe ${number}` })),
        )
        .returning({ id: buildingGroups.id, number: buildingGroups.number });
      for (const row of created) {
        groupIds.set(row.number, row.id);
      }
    }
    const iwsIds = new Map(existing.iwsCodes.map((iws) => [iwsKey(iws), iws.id]));
    if (plan.newIwsCodes.length > 0) {
      const created = await tx
        .insert(iwsCodes)
        .values(plan.newIwsCodes.map((iws) => ({ tenantId, ...iws })))
        .returning({ id: iwsCodes.id, letter: iwsCodes.letter, number: iwsCodes.number });
      for (const row of created) {
        iwsIds.set(iwsKey(row), row.id);
      }
    }
    const linkRows = plan.newLinks.flatMap((link) => {
      const buildingGroupId = groupIds.get(link.buildingGroup);
      const iwsCodeId = iwsIds.get(iwsKey(link.iws));
      return buildingGroupId === undefined || iwsCodeId === undefined
        ? []
        : [{ tenantId, buildingGroupId, iwsCodeId }];
    });
    for (const chunk of chunks(linkRows)) {
      await tx
        .insert(buildingGroupIwsCodes)
        .values([...chunk])
        .onConflictDoNothing();
    }

    const cabinetIds = new Map(
      existing.cabinets.flatMap((cabinet) => {
        const group = existing.groups.find((entry) => entry.id === cabinet.buildingGroupId);
        return group === undefined
          ? []
          : [[cabinetLabel({ ...cabinet, buildingGroup: group.number }), cabinet.id] as const];
      }),
    );
    const iwsIdOf = (iws: IwsCode | undefined): string | null =>
      iws === undefined ? null : (iwsIds.get(iwsKey(iws)) ?? null);

    const newCabinets = plan.cabinets.flatMap((entry) => {
      if (entry.action !== "create") {
        return [];
      }
      const { cabinet } = entry;
      const buildingGroupId = groupIds.get(cabinet.buildingGroup);
      return buildingGroupId === undefined
        ? []
        : [
            {
              tenantId,
              buildingGroupId,
              firstPlant: cabinet.firstPlant,
              suffix: cabinet.suffix,
              name: cabinet.name,
              roomNumber: cabinet.roomNumber ?? null,
              iwsCodeId: iwsIdOf(cabinet.iws),
              importRemark: cabinet.remark ?? null,
              importIssue: cabinet.issue ?? null,
              numberStatus: "confirmed" as const,
            },
          ];
    });
    for (const chunk of chunks(newCabinets)) {
      const created = await tx
        .insert(controlCabinets)
        .values([...chunk])
        .returning({
          id: controlCabinets.id,
          buildingGroupId: controlCabinets.buildingGroupId,
          firstPlant: controlCabinets.firstPlant,
          suffix: controlCabinets.suffix,
        });
      for (const row of created) {
        const group = [...groupIds].find(([, id]) => id === row.buildingGroupId)?.[0];
        if (group !== undefined) {
          cabinetIds.set(cabinetLabel({ ...row, buildingGroup: group }), row.id);
        }
      }
    }
    let cabinetsUpdated = 0;
    for (const entry of plan.cabinets) {
      if (entry.action !== "update") {
        continue;
      }
      const { cabinet } = entry;
      // Ohne IWS in der Anlagedatenbank bleibt der bisherige Code stehen.
      const iwsCodeId =
        iwsIdOf(cabinet.iws) ??
        existing.cabinets.find((row) => row.id === entry.id)?.iwsCodeId ??
        null;
      await tx
        .update(controlCabinets)
        .set({
          name: cabinet.name,
          roomNumber: cabinet.roomNumber ?? null,
          iwsCodeId,
          importRemark: cabinet.remark ?? null,
          importIssue: cabinet.issue ?? null,
          numberStatus: "confirmed",
          version: sql`${controlCabinets.version} + 1`,
          updatedAt: sql`now()`,
        })
        .where(eq(controlCabinets.id, entry.id));
      cabinetsUpdated += 1;
    }

    const newPlants = plan.plants.flatMap((entry) => {
      const buildingGroupId = groupIds.get(entry.buildingGroup);
      const controlCabinetId = cabinetIds.get(entry.cabinet);
      if (
        entry.action !== "create" ||
        buildingGroupId === undefined ||
        controlCabinetId === undefined
      ) {
        return [];
      }
      return [
        {
          tenantId,
          buildingGroupId,
          controlCabinetId,
          code: entry.code,
          fromPlantDatabase: true,
          name: entry.plant.name,
          roomNumber: entry.plant.roomNumber ?? null,
          importRemark: entry.plant.remark ?? null,
          importIssue: entry.plant.issue ?? null,
          numberStatus: "confirmed" as const,
        },
      ];
    });
    for (const chunk of chunks(newPlants)) {
      await tx.insert(plants).values([...chunk]);
    }
    let plantsUpdated = 0;
    for (const entry of plan.plants) {
      if (entry.action !== "update" || entry.id === undefined) {
        continue;
      }
      await tx
        .update(plants)
        .set({
          fromPlantDatabase: true,
          name: entry.plant.name,
          roomNumber: entry.plant.roomNumber ?? null,
          importRemark: entry.plant.remark ?? null,
          importIssue: entry.plant.issue ?? null,
          numberStatus: "confirmed",
          version: sql`${plants.version} + 1`,
          updatedAt: sql`now()`,
        })
        .where(and(eq(plants.id, entry.id)));
      plantsUpdated += 1;
    }

    const applied: AppliedImport = {
      groups: plan.newGroups.length,
      iwsCodes: plan.newIwsCodes.length,
      cabinetsCreated: newCabinets.length,
      cabinetsUpdated,
      plantsCreated: newPlants.length,
      plantsUpdated,
    };
    // Ein Ereignis mit Geltungsbereich statt Tausender einzelner (AGENTS.md, Massenänderungen).
    await recordChange(tx, {
      ...actor,
      // Der Import betrifft Schaltschränke vieler Gebäudegruppen: alle laden neu; das Ereignis enthält nur Zahlen.
      visibility: { kind: "tenant" },
      entity: "control_cabinet",
      operation: "bulk-update",
      scope: {
        import: "plant-database",
        ...Object.fromEntries(Object.entries(applied).map(([key, value]) => [key, String(value)])),
      },
      oldValues: undefined,
      newValues: { import: "Anlagedatenbank" },
    });
    return applied;
  }
}
