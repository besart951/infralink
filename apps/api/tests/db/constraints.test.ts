import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import type { TestDatabase } from "./database.fixture.ts";
import { seedFieldDevice, seedStructure, startTestDatabase } from "./database.fixture.ts";

let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await database.stop();
});

/** Legt die Struktur bis zum Feldgerät als Eigentümer an. */
async function seedObjects(): Promise<{ controllerId: string; fieldDeviceId: string }> {
  const structure = await seedStructure(database.admin, database.tenantA);
  const fieldDeviceId = await seedFieldDevice(database.admin, database.tenantA, structure);
  return { controllerId: structure.controllerId, fieldDeviceId };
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
    ids = await seedObjects();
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

  test("Object Name auch im selben Controller eindeutig (PR-01)", async () => {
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
      "insert into catalog_version (tenant_id, number, label) values ($1, 9001, 'Master V2.2.3') returning id",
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

test("PR-01 #244 · Gleichzeitige Object Names über zwei SPS serialisieren, Mandanten trennen", async () => {
  const db = database.admin;
  const first = await seedStructure(db, database.tenantA, { groupNumber: 236 });
  const second = await seedStructure(db, database.tenantA, { groupNumber: 237 });
  const other = await seedStructure(db, database.tenantB, { groupNumber: 236 });
  const insert = async (tenant: string, structure: typeof first) => {
    const device = await seedFieldDevice(db, tenant, structure);
    return db.query(
      "insert into bacnet_object(tenant_id,field_device_id,controller_id,type,address,object_name,description) values ($1,$2,$3,'AO',1,'B015_236_3614_AAA_VrlPue01_AO01','Test')",
      [tenant, device, structure.controllerId],
    );
  };
  const results = await Promise.allSettled([
    insert(database.tenantA, first),
    insert(database.tenantA, second),
  ]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find((result) => result.status === "rejected")?.reason).toMatchObject({
    code: "23505",
    constraint: "bacnet_object_name_uq",
  });
  expect((await insert(database.tenantB, other)).rowCount).toBe(1);
});

test("PR-01 #244 · Parallele SPS in verschiedenen Medienschränken können denselben Device Name nur einmal belegen", async () => {
  const db = database.admin;
  const tenant = database.tenantA;
  const { buildingGroupId } = await seedStructure(db, tenant, { groupNumber: 238 });
  const iws = (
    await db.query<{ id: string }>(
      "insert into iws_code (tenant_id, letter,number) values ($1,'B',15) returning id",
      [tenant],
    )
  ).rows[0]?.id;
  await db.query(
    "insert into building_group_iws_code(tenant_id,building_group_id,iws_code_id)values($1,$2,$3)",
    [tenant, buildingGroupId, iws],
  );
  const cabinets = await db.query<{ id: string }>(
    `insert into control_cabinet(tenant_id,building_group_id,first_plant,suffix,iws_code_id,name)
  select $1,$2,6500,n,$3,'Medienschrank' from generate_series(1,2) as n returning id`,
    [tenant, buildingGroupId, iws],
  );
  const insert = (id: string, instance: number) =>
    db.query(
      "insert into sps_controller(tenant_id,control_cabinet_id,letter,device_instance)values($1,$2,'A',$3)",
      [tenant, id, instance],
    );
  const results = await Promise.allSettled(
    cabinets.rows.map(({ id }, i) => insert(id, 1_701_238 + i)),
  );
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.find((result) => result.status === "rejected")?.reason).toMatchObject({
    code: "23505",
    constraint: "sps_controller_device_name_uq",
  });
});
