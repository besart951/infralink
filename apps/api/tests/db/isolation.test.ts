import { FZAG_NAMING_SCHEME } from "@infralink/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { eventsSince } from "../../src/db/change-log.ts";
import { inTenantTransaction } from "../../src/db/tenant-transactions.ts";
import { BuildingGroupRepository } from "../../src/structure/building-group.repository.ts";
import type { StructureIds, TestDatabase } from "./database.fixture.ts";
import {
  asTenant,
  insertId,
  seedFieldDevice,
  seedStructure,
  startTestDatabase,
} from "./database.fixture.ts";

let database: TestDatabase;
let structureA: StructureIds;
let structureB: StructureIds;

/** Fehlermeldung samt `cause`-Kette, oder «kein Fehler». */
async function failure(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error: unknown) {
    const messages: Array<string> = [];
    let current: unknown = error;
    while (current instanceof Error) {
      messages.push(current.message);
      current = current.cause;
    }
    return messages.join(" | ");
  }
  return "kein Fehler";
}

function sleep(ms: number): Promise<"pending"> {
  return new Promise((resolve) => {
    setTimeout(() => resolve("pending"), ms);
  });
}

beforeAll(async () => {
  database = await startTestDatabase();
  structureA = await asTenant(database, database.tenantA, (client) =>
    seedStructure(client, database.tenantA),
  );
  structureB = await asTenant(database, database.tenantB, (client) =>
    seedStructure(client, database.tenantB, { instance: 1_600_228 }),
  );
}, 120_000);

afterAll(async () => {
  await database.stop();
});

describe("Fremdschlüssel prüfen den Mandanten (FA-101)", () => {
  test("Mandant A kann keinen Schaltschrank an die Gebäudegruppe von B hängen", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query(
          "insert into control_cabinet (tenant_id, building_group_id, first_plant, name) values ($1, $2, 2111, 'Fremd')",
          [database.tenantA, structureB.buildingGroupId],
        ),
      ),
    );
    expect(message).toMatch(/control_cabinet_building_group_fk/);
  });

  test("Mandant A kann keinen Controller von B mit seiner Anlage verknüpfen", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query(
          "insert into controller_plant (tenant_id, controller_id, plant_id) values ($1, $2, $3)",
          [database.tenantA, structureB.controllerId, structureA.plantId],
        ),
      ),
    );
    expect(message).toMatch(/controller_plant_controller_fk/);
  });

  test("Löschen bei Mandant B lässt die Daten von A unberührt", async () => {
    await asTenant(database, database.tenantB, (client) =>
      client.query("delete from controller_plant where controller_id = $1", [
        structureB.controllerId,
      ]),
    );
    const { rows } = await database.admin.query<{ count: string }>(
      "select count(*) from controller_plant where tenant_id = $1",
      [database.tenantA],
    );
    expect(rows[0]?.count).toBe("1");
    await asTenant(database, database.tenantB, (client) =>
      client.query(
        "insert into controller_plant (tenant_id, controller_id, plant_id) values ($1, $2, $3)",
        [database.tenantB, structureB.controllerId, structureB.plantId],
      ),
    );
  });
});

describe("Konsistenz redundanter Spalten (AGENTS.md Invarianten)", () => {
  test("Anlage liegt in derselben Gebäudegruppe wie ihr Schaltschrank", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, async (client) => {
        const otherGroup = await insertId(
          client,
          "insert into building_group (tenant_id, number, name) values ($1, 229, 'Andere')",
          [database.tenantA],
        );
        await client.query(
          "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 2111, 'Lüftung')",
          [database.tenantA, otherGroup, structureA.cabinetId],
        );
      }),
    );
    expect(message).toMatch(/plant_control_cabinet_fk/);
  });

  test("Feldgerät nur für Anlagen, die der Controller steuert (FA-208)", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, async (client) => {
        const plant = await insertId(
          client,
          "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 2111, 'Lüftung')",
          [database.tenantA, structureA.buildingGroupId, structureA.cabinetId],
        );
        await seedFieldDevice(client, database.tenantA, { ...structureA, plantId: plant });
      }),
    );
    expect(message).toMatch(/field_device_controller_plant_fk/);
  });

  test("BACnet-Objekt gehört zum Controller seines Feldgeräts", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, async (client) => {
        const device = await seedFieldDevice(client, database.tenantA, structureA, 2);
        const other = await insertId(
          client,
          "insert into sps_controller (tenant_id, control_cabinet_id, letter, device_instance) values ($1, $2, 'B', 1501228)",
          [database.tenantA, structureA.cabinetId],
        );
        await client.query(
          "insert into bacnet_object (tenant_id, field_device_id, controller_id, type, address, object_name, description) values ($1, $2, $3, 'AI', 1, 'X', 'Test')",
          [database.tenantA, device, other],
        );
      }),
    );
    expect(message).toMatch(/bacnet_object_field_device_fk/);
  });

  test("MS/TP-Gerät mit Buchstabe A kollidiert mit dem Controller und wird abgewiesen", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query(
          "insert into mstp_device (tenant_id, controller_id, letter, name) values ($1, $2, 'A', 'Raumregler')",
          [database.tenantA, structureA.controllerId],
        ),
      ),
    );
    expect(message).toMatch(/mstp_device_ck/);
  });
});

describe("Transaktionen", () => {
  test("ein abgefangener DUPLICATE verwirft frühere Schreibvorgänge nicht (Savepoint)", async () => {
    const repository = new BuildingGroupRepository();
    const actor = { tenantId: database.tenantB, actorId: undefined };
    const results = await inTenantTransaction(database.app.db, database.tenantB, async (tx) => {
      const first = await repository.create(tx, actor, { number: 300, name: "Dock A" });
      const duplicate = await repository.create(tx, actor, { number: 300, name: "Dock A" });
      const second = await repository.create(tx, actor, { number: 301, name: "Dock B" });
      return [first.ok, duplicate.ok ? "ok" : duplicate.error.code, second.ok];
    });
    expect(results).toEqual([true, "DUPLICATE", true]);
    const { rows } = await database.admin.query<{ number: number }>(
      "select number from building_group where tenant_id = $1 and number in (300, 301) order by number",
      [database.tenantB],
    );
    expect(rows.map((row) => row.number)).toEqual([300, 301]);
  });

  test("Umbenennen ohne Änderung schreibt weder Version noch Ereignis", async () => {
    const repository = new BuildingGroupRepository();
    const actor = { tenantId: database.tenantB, actorId: undefined };
    const outcome = await inTenantTransaction(database.app.db, database.tenantB, async (tx) => {
      const created = await repository.create(tx, actor, { number: 302, name: "Dock C" });
      if (!created.ok) {
        throw new Error("Anlegen fehlgeschlagen");
      }
      return repository.rename(tx, actor, created.value.id, created.value.version, "Dock C");
    });
    expect(outcome.ok && outcome.value.version).toBe(1);
    const { rows } = await database.admin.query<{ count: string }>(
      "select count(*) from domain_event where entity_id = $1 and operation = 'update'",
      [outcome.ok ? outcome.value.id : ""],
    );
    expect(rows[0]?.count).toBe("0");
  });

  test("Veröffentlichen wartet auf eine laufende Änderung an einem Katalogeintrag (FA-403)", async () => {
    const entryClient = await database.app.pool.connect();
    const publishClient = await database.app.pool.connect();
    try {
      for (const client of [entryClient, publishClient]) {
        await client.query("begin");
        await client.query("select set_config('app.tenant_id', $1, true)", [database.tenantA]);
      }
      await entryClient.query(
        "insert into notification_class (tenant_id, catalog_version_id, number, name) values ($1, $2, 98, 'Störung')",
        [database.tenantA, structureA.catalogVersionId],
      );
      const publish = publishClient
        .query(
          "update catalog_version set status = 'published', published_at = now() where id = $1",
          [structureA.catalogVersionId],
        )
        .then(() => "published" as const);
      expect(await Promise.race([publish, sleep(300)])).toBe("pending");
      await entryClient.query("commit");
      expect(await publish).toBe("published");
      await publishClient.query("commit");
    } finally {
      entryClient.release();
      publishClient.release();
    }
    const message = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query("update notification_class set name = 'X' where catalog_version_id = $1", [
          structureA.catalogVersionId,
        ]),
      ),
    );
    expect(message).toMatch(/unveränderlich/);
  });
});

describe("Outbox nachholen ohne Lücken (FA-707)", () => {
  test("ein spät committetes Ereignis mit kleinerer Nummer geht nicht verloren", async () => {
    const insertEvent = (client: pg.ClientBase, entity: string) =>
      client.query(
        "insert into domain_event (tenant_id, entity, operation) values ($1, $2, 'update')",
        [database.tenantA, entity],
      );
    const { rows } = await database.admin.query<{ seq: string }>(
      "select coalesce(max(seq), 0) as seq from domain_event",
    );
    const start = Number(rows[0]?.seq ?? 0);

    const slow = await database.app.pool.connect();
    try {
      await slow.query("begin");
      await slow.query("select set_config('app.tenant_id', $1, true)", [database.tenantA]);
      await insertEvent(slow, "slow");
      await asTenant(database, database.tenantA, (client) => insertEvent(client, "fast"));

      const whileOpen = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
        eventsSince(tx, start),
      );
      expect(whileOpen.map((event) => event.entity)).toEqual([]);

      await slow.query("commit");
    } finally {
      slow.release();
    }
    const afterCommit = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
      eventsSince(tx, start),
    );
    expect(afterCommit.map((event) => event.entity)).toEqual(["slow", "fast"]);
  });
});

describe("Mandanten verwalten und löschen", () => {
  test("die Anwendung kann Mandanten weder anlegen noch löschen", async () => {
    const insert = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query("insert into tenant (name, naming_scheme) values ('X', '{}')"),
      ),
    );
    const remove = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query("delete from tenant where id = $1", [database.tenantA]),
      ),
    );
    const call = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query("select delete_tenant($1)", [database.tenantA]),
      ),
    );
    expect([insert, remove, call].every((message) => /permission denied/.test(message))).toBe(true);
  });

  test("die Wartungsrolle löscht einen Mandanten samt veröffentlichtem Katalog; das Audit-Log bleibt", async () => {
    const { rows } = await database.admin.query<{ id: string }>(
      "insert into tenant (name, naming_scheme) values ('Ehemaliger Mandant', $1) returning id",
      [JSON.stringify(FZAG_NAMING_SCHEME)],
    );
    const tenantC = rows[0]?.id ?? "";
    const repository = new BuildingGroupRepository();
    await asTenant(database, tenantC, async (client) => {
      const ids = await seedStructure(client, tenantC, { instance: 1_700_228 });
      await seedFieldDevice(client, tenantC, ids);
      await client.query(
        "insert into notification_class (tenant_id, catalog_version_id, number, name) values ($1, $2, 98, 'Störung')",
        [tenantC, ids.catalogVersionId],
      );
      await client.query("update catalog_version set status = 'published' where id = $1", [
        ids.catalogVersionId,
      ]);
    });
    await inTenantTransaction(database.app.db, tenantC, (tx) =>
      repository.create(
        tx,
        { tenantId: tenantC, actorId: undefined },
        { number: 500, name: "Werft" },
      ),
    );

    await database.maintenance.query("select delete_tenant($1)", [tenantC]);

    const remaining = await database.admin.query<{
      tenants: string;
      groups: string;
      audit: string;
    }>(
      `select (select count(*) from tenant where id = $1) as tenants,
              (select count(*) from building_group where tenant_id = $1) as groups,
              (select count(*) from audit_log where tenant_id = $1) as audit`,
      [tenantC],
    );
    expect(remaining.rows[0]).toEqual({ tenants: "0", groups: "0", audit: "1" });
  });

  test("auch die Eigentümerrolle kann das Audit-Log nicht leeren (FA-704)", async () => {
    expect(await failure(database.admin.query("delete from audit_log"))).toMatch(/unveränderlich/);
    expect(await failure(database.admin.query("truncate audit_log"))).toMatch(/unveränderlich/);
  });
});

describe("Metatest: jede Tabelle ist mandantengetrennt", () => {
  test("RLS an, mindestens eine Policy und eine Spalte tenant_id", async () => {
    const { rows } = await database.admin.query<{
      table: string;
      rls: boolean;
      policies: string;
      tenant_column: string;
    }>(
      `select c.relname as table, c.relrowsecurity as rls,
              (select count(*) from pg_policies p where p.tablename = c.relname) as policies,
              (select count(*) from information_schema.columns k
                 where k.table_name = c.relname and k.column_name in ('tenant_id', 'id')
                   and (c.relname = 'tenant' or k.column_name = 'tenant_id')) as tenant_column
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relname not like '__drizzle%'
        order by c.relname`,
    );
    expect(rows.length).toBeGreaterThan(15);
    const unprotected = rows.filter(
      (row) => !row.rls || row.policies === "0" || row.tenant_column === "0",
    );
    expect(unprotected.map((row) => row.table)).toEqual([]);
  });

  test("jeder Fremdschlüssel auf eine Mandantentabelle enthält tenant_id", async () => {
    const { rows } = await database.admin.query<{ name: string }>(
      `select con.conname as name
         from pg_constraint con
         join pg_class target on target.oid = con.confrelid
        where con.contype = 'f' and target.relname <> 'tenant'
          and not exists (
            select 1 from pg_attribute a
             where a.attrelid = con.conrelid and a.attnum = any (con.conkey) and a.attname = 'tenant_id')`,
    );
    expect(rows.map((row) => row.name)).toEqual([]);
  });

  test("die Anwendung liest keine Sequenzstände", async () => {
    const { rows } = await database.admin.query<{ readable: boolean }>(
      "select bool_or(has_sequence_privilege('infralink_app', c.oid, 'SELECT')) as readable from pg_class c where c.relkind = 'S'",
    );
    expect(rows[0]?.readable).toBe(false);
  });
});
