import { insertId } from "../db/database.fixture.ts";
import type { Harness } from "./harness.ts";

/** Gemeinsame Grundlage für T-04 und T-18, ohne Feldgeräte und ohne Projektzuordnung. */
export async function referenceController(h: Harness) {
  const admin = h.database.admin;
  const tenant = h.tenant;
  const iws = await insertId(
    admin,
    "insert into iws_code (tenant_id, letter, number) values ($1, 'B', 15)",
    [tenant],
  );
  const group = await insertId(
    admin,
    "insert into building_group (tenant_id, number, name) values ($1, 228, 'Busgate Süd')",
    [tenant],
  );
  await admin.query(
    "insert into building_group_iws_code (tenant_id, building_group_id, iws_code_id) values ($1, $2, $3)",
    [tenant, group, iws],
  );
  const cabinet = await insertId(
    admin,
    "insert into control_cabinet (tenant_id, building_group_id, first_plant, name, iws_code_id) values ($1, $2, 1111, 'Klimazentrale', $3)",
    [tenant, group, iws],
  );
  const plant2111 = await insertId(
    admin,
    "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 2111, 'Raumautomation')",
    [tenant, group, cabinet],
  );
  const controllerB = await insertId(
    admin,
    "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'B', 1501228)",
    [tenant, cabinet],
  );
  await admin.query(
    "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
    [tenant, controllerB, plant2111, cabinet],
  );
  for (const [index, roomNumber] of [
    [1, "1-125"],
    [2, "1-130"],
    [3, "1-146"],
  ] as const) {
    await admin.query(
      "insert into room (tenant_id, plant_id, kind, index, room_number, name) values ($1, $2, 'R', $3, $4, 'Raum')",
      [tenant, plant2111, index, roomNumber],
    );
  }
  return { cabinet, plant2111, controllerB };
}
