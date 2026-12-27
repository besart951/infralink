import { controllerGaDevice } from "@infralink/domain";
import { and, eq } from "drizzle-orm";
import type { TenantTx } from "../db/database.ts";
import {
  buildingGroups as groups,
  controlCabinets as cabinets,
  projectControlCabinets as assignment,
  projects,
} from "../db/schema/index.ts";

export type EngineeringScope = { tenantId: string; projectId: string; controllerId: string };
export function controllerName(
  row: { group: number; plant: number; suffix: number },
  letter: string,
) {
  return [
    String(row.group).padStart(3, "0"),
    String(row.plant).padStart(4, "0"),
    String(row.suffix).padStart(2, "0"),
    controllerGaDevice(letter),
  ].join(" ");
}
export class EngineeringRepository {
  async globalName(
    tx: TenantTx,
    tenantId: string,
    controller: { controlCabinetId: string; letter: string },
  ) {
    const [row] = await tx
      .select({ group: groups.number, plant: cabinets.firstPlant, suffix: cabinets.suffix })
      .from(cabinets)
      .innerJoin(
        groups,
        and(eq(groups.tenantId, tenantId), eq(groups.id, cabinets.buildingGroupId)),
      )
      .where(and(eq(cabinets.tenantId, tenantId), eq(cabinets.id, controller.controlCabinetId)))
      .for("share");
    return row ? controllerName(row, controller.letter) : null;
  }
  async project(
    tx: TenantTx,
    tenantId: string,
    controller: { controlCabinetId: string; letter: string },
    lock = false,
  ) {
    const query = tx
      .select({
        id: projects.id,
        name: projects.name,
        group: groups.number,
        plant: cabinets.firstPlant,
        suffix: cabinets.suffix,
      })
      .from(assignment)
      .innerJoin(
        projects,
        and(eq(projects.tenantId, tenantId), eq(assignment.projectId, projects.id)),
      )
      .innerJoin(
        cabinets,
        and(eq(cabinets.tenantId, tenantId), eq(assignment.controlCabinetId, cabinets.id)),
      )
      .innerJoin(
        groups,
        and(eq(groups.tenantId, tenantId), eq(groups.id, cabinets.buildingGroupId)),
      )
      .where(
        and(
          eq(assignment.tenantId, tenantId),
          eq(assignment.controlCabinetId, controller.controlCabinetId),
          eq(projects.status, "open"),
        ),
      );
    const [row] = await (lock ? query.for("share") : query);
    if (!row) {
      return null;
    }
    const name = controllerName(row, controller.letter);
    return { id: row.id, name: row.name, controllerName: name };
  }
}
