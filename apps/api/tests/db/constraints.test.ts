import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import type { TestDatabase } from "./database.fixture.ts";
import { startTestDatabase } from "./database.fixture.ts";

let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await database.stop();
});

/** Legt Gebäudegruppe, Schaltschrank, Anlage, Controller und Feldgerät als Eigentümer an. */
async function seedFieldDevice(): Promise<{ controllerId: string; fieldDeviceId: string }> {
  const q = database.admin;
  const tenant = database.tenantA;
  const bg = await q.query<{ id: string }>(
    "insert into building_group (tenant_id, number, name) values ($1, 228, 'Busgate Süd') returning id",
    [tenant],
  );
  const bgId = bg.rows[0]?.id;
  const cabinet = await q.query<{ id: string }>(
    "insert into control_cabinet (tenant_id, building_group_id, first_plant, name) values ($1, $2, 1111, 'Klimazentrale') returning id",
    [tenant, bgId],
  );
  const cabinetId = cabinet.rows[0]?.id;
  const plant = await q.query<{ id: string }>(
    "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 3614, 'Heizgruppe') returning id",
    [tenant, bgId, cabinetId],
  );
  const controller = await q.query<{ id: string }>(
    "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'A', 1500228) returning id",
    [tenant, cabinetId],
  );
  const controllerId = controller.rows[0]?.id ?? "";
  const device = await q.query<{ id: string }>(
    "insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position, template_pattern, template_version) values ($1, $2, $3, 'Vrl', 'Pue', 1, 'AaaPueNN', 1) returning id",
    [tenant, controllerId, plant.rows[0]?.id],
  );
  return { controllerId, fieldDeviceId: device.rows[0]?.id ?? "" };
}

function insertObject(
  ids: { controllerId: string; fieldDeviceId: string },
  type: string,
  address: number,
  extra = "",
) {
  return database.admin.query(
    `insert into bacnet_object (tenant_id, field_device_id, controller_id, type, address, object_name, description${extra === "" ? "" : ", hw_di"})
     values ($1, $2, $3, $4, $5, $6, 'Test'${extra === "" ? "" : `, ${extra}`})`,
    [
      database.tenantA,
      ids.fieldDeviceId,
      ids.controllerId,
      type,
      address,
      `B015_228_3614_AAA_VrlPue01_${type}${address}`,
    ],
  );
}

describe("Invarianten als Datenbank-Constraints (AGENTS.md)", () => {
  let ids: { controllerId: string; fieldDeviceId: string };

  beforeAll(async () => {
    ids = await seedFieldDevice();
  });

  test("SPS-Controller ohne Schaltschrank ist unmöglich (PR-21)", async () => {
    await expect(
      database.admin.query(
        "insert into sps_controller (tenant_id, letter, device_instance) values ($1, 'B', 1501228)",
        [database.tenantA],
      ),
    ).rejects.toThrow(/control_cabinet_id/);
  });

  test("NC dreistellig erlaubt, andere Typen höchstens 99", async () => {
    await expect(insertObject(ids, "NC", 224)).resolves.toBeDefined();
    await expect(insertObject(ids, "AO", 100)).rejects.toThrow(/bacnet_object_address_ck/);
  });

  test("HW-Punkte als Anzahl ab 0, z. B. DI 3 (PR-20)", async () => {
    await expect(insertObject(ids, "MI", 1, "3")).resolves.toBeDefined();
    await expect(insertObject(ids, "MI", 2, "-1")).rejects.toThrow(/bacnet_object_hw_ck/);
  });

  test("Object Name eindeutig pro Controller (PR-01)", async () => {
    await insertObject(ids, "AV", 1);
    await expect(
      database.admin.query(
        "insert into bacnet_object (tenant_id, field_device_id, controller_id, type, address, object_name, description) values ($1, $2, $3, 'AV', 2, 'B015_228_3614_AAA_VrlPue01_AV1', 'Test')",
        [database.tenantA, ids.fieldDeviceId, ids.controllerId],
      ),
    ).rejects.toThrow(/bacnet_object_name_uq/);
  });

  test("Device Instance ausserhalb des BACnet-Bereichs wird abgewiesen (PR-09)", async () => {
    const cabinet = await database.admin.query<{ id: string }>(
      "select id from control_cabinet limit 1",
    );
    await expect(
      database.admin.query(
        "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'C', 4200228)",
        [database.tenantA, cabinet.rows[0]?.id],
      ),
    ).rejects.toThrow(/sps_controller_instance_ck/);
  });
});

describe("Veröffentlichte Katalogversionen sind unveränderlich (FA-403)", () => {
  test("Einträge lassen sich nach dem Veröffentlichen nicht mehr ändern", async () => {
    const q = database.admin;
    const version = await q.query<{ id: string }>(
      "insert into catalog_version (tenant_id, number, label) values ($1, 1, 'Master V2.2.3') returning id",
      [database.tenantA],
    );
    const versionId = version.rows[0]?.id;
    await q.query(
      "insert into notification_class (tenant_id, catalog_version_id, number, name) values ($1, $2, 98, 'Störung')",
      [database.tenantA, versionId],
    );
    await q.query(
      "update catalog_version set status = 'published', published_at = now() where id = $1",
      [versionId],
    );
    await expect(
      q.query("update notification_class set name = 'X' where catalog_version_id = $1", [
        versionId,
      ]),
    ).rejects.toThrow(/unveränderlich/);
    await expect(
      q.query(
        "insert into notification_class (tenant_id, catalog_version_id, number, name) values ($1, $2, 100, 'Neu')",
        [database.tenantA, versionId],
      ),
    ).rejects.toThrow(/unveränderlich/);
    await expect(
      q.query("update catalog_version set label = 'X' where id = $1", [versionId]),
    ).rejects.toThrow(/unveränderlich/);
  });
});
