import { FZAG_NAMING_SCHEME } from "@infralink/domain";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { cursorAtSeq, eventsSince, START_CURSOR } from "../../src/db/change-log.ts";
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
          "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
          [database.tenantA, structureB.controllerId, structureA.plantId, structureA.cabinetId],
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
        "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
        [database.tenantB, structureB.controllerId, structureB.plantId, structureB.cabinetId],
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
    const start = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
      cursorAtSeq(tx, Number(rows[0]?.seq ?? 0)),
    );

    const slow = await database.app.pool.connect();
    try {
      await slow.query("begin");
      await slow.query("select set_config('app.tenant_id', $1, true)", [database.tenantA]);
      await insertEvent(slow, "slow");
      await asTenant(database, database.tenantA, (client) => insertEvent(client, "fast"));

      const whileOpen = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
        eventsSince(tx, start),
      );
      expect(whileOpen.events.map((event) => event.entity)).toEqual([]);
      expect(whileOpen.pending).toBe(true);

      await slow.query("commit");
    } finally {
      slow.release();
    }
    const afterCommit = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
      eventsSince(tx, start),
    );
    expect(afterCommit.events.map((event) => event.entity)).toEqual(["slow", "fast"]);
    expect(afterCommit.pending).toBe(false);
  });

  test("spät committete Transaktion mit kleinerer Nummer geht nicht verloren (Review M8)", async () => {
    const insertEvent = (client: pg.ClientBase, entity: string) =>
      client.query(
        "insert into domain_event (tenant_id, entity, operation) values ($1, $2, 'update')",
        [database.tenantA, entity],
      );
    const { rows } = await database.admin.query<{ seq: string }>(
      "select coalesce(max(seq), 0) as seq from domain_event",
    );
    const start = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
      cursorAtSeq(tx, Number(rows[0]?.seq ?? 0)),
    );
    const early = await database.app.pool.connect();
    const late = await database.app.pool.connect();
    try {
      // B bekommt zuerst eine Transaktions-ID, A danach; A schreibt zuerst (kleinere Nummer), B committet zuerst.
      await early.query("begin");
      await early.query("select set_config('app.tenant_id', $1, true)", [database.tenantA]);
      await early.query("select pg_current_xact_id()");
      await late.query("begin");
      await late.query("select set_config('app.tenant_id', $1, true)", [database.tenantA]);
      await insertEvent(late, "a-klein");
      await insertEvent(early, "b-gross");
      await early.query("commit");
      const first = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
        eventsSince(tx, start),
      );
      expect(first.events.map((event) => event.entity)).toEqual(["b-gross"]);
      const last = first.events.at(-1);
      await late.query("commit");
      const second = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
        eventsSince(tx, last === undefined ? start : { txId: last.txId, seq: last.seq }),
      );
      expect(second.events.map((event) => event.entity)).toEqual(["a-klein"]);
    } finally {
      early.release();
      late.release();
    }
  });

  test("nach dem Aufräumen der Outbox verlangt ein zu alter Stand ein Neuladen", async () => {
    await database.admin.query("update domain_event set created_at = now() - interval '8 days'");
    const { rows } = await database.maintenance.query<{ deleted: string }>(
      "select prune_domain_events() as deleted",
    );
    expect(Number(rows[0]?.deleted)).toBeGreaterThan(0);
    const batch = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
      eventsSince(tx, START_CURSOR),
    );
    expect(batch.resetRequired).toBe(true);
    const direct = await failure(database.maintenance.query("delete from domain_event"));
    expect(direct).toMatch(/permission denied/);
  });
});

describe("Härtung gegen Umgehung (Review M2)", () => {
  test("eine temporäre Tabelle catalog_version täuscht die Katalogsperre nicht (FA-403)", async () => {
    const attack = () =>
      failure(
        asTenant(database, database.tenantA, async (client) => {
          await client.query("create temp table catalog_version (id uuid, status text)");
          await client.query("insert into catalog_version values ($1, 'draft')", [
            structureA.catalogVersionId,
          ]);
          await client.query(
            "update notification_class set name = 'Hack' where catalog_version_id = $1",
            [structureA.catalogVersionId],
          );
        }),
      );
    // Erste Schutzschicht: die Anwendung darf keine temporären Tabellen anlegen.
    expect(await attack()).toMatch(/permission denied/);
    // Zweite Schutzschicht: auch mit dem Recht lesen die Trigger nur public.catalog_version.
    await database.admin.query("grant temporary on database test to infralink_app");
    try {
      expect(await attack()).toMatch(/unveränderlich/);
    } finally {
      await database.admin.query("revoke temporary on database test from infralink_app");
    }
  });

  test("eine Login-Rolle als Mitglied der App-Rolle kann veröffentlichte Kataloge nicht entsperren", async () => {
    await database.admin.query("create role api_login login password 'x' in role infralink_app");
    const url = new URL(database.appUrl);
    url.username = "api_login";
    url.password = "x";
    const member = new pg.Pool({ connectionString: url.toString() });
    try {
      const client = await member.connect();
      try {
        await client.query("begin");
        await client.query("set role infralink_app");
        await client.query("select set_config('app.tenant_id', $1, true)", [database.tenantA]);
        await client.query("select set_config('app.tenant_delete', $1, true)", [database.tenantA]);
        const message = await failure(
          client.query("update catalog_version set status = 'draft' where id = $1", [
            structureA.catalogVersionId,
          ]),
        );
        expect(message).toMatch(/unveränderlich/);
      } finally {
        await client.query("rollback");
        client.release();
      }
    } finally {
      await member.end();
    }
  });

  test("IWS-Code des Schaltschranks gehört zu seiner Gebäudegruppe (FA-201)", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, async (client) => {
        const iws = await insertId(
          client,
          "insert into iws_code (tenant_id, letter, number) values ($1, 'B', 15)",
          [database.tenantA],
        );
        await client.query(
          "insert into control_cabinet (tenant_id, building_group_id, first_plant, suffix, name, iws_code_id) values ($1, $2, 1111, 1, 'Zweiter', $3)",
          [database.tenantA, structureA.buildingGroupId, iws],
        );
      }),
    );
    expect(message).toMatch(/control_cabinet_iws_code_fk/);
  });

  test("Feldgerät verweist nur auf eine Vorlage seiner Katalogversion (FA-401)", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, (client) =>
        client.query(
          `insert into field_device (tenant_id, controller_id, plant_id, system_part, apparatus, position,
             catalog_version_id, template_pattern, template_version)
           values ($1, $2, $3, 'Vrl', 'Pue', 9, $4, 'GIBTSNICHT', 1)`,
          [
            database.tenantA,
            structureA.controllerId,
            structureA.plantId,
            structureA.catalogVersionId,
          ],
        ),
      ),
    );
    expect(message).toMatch(/field_device_template_fk/);
  });

  test("Controller steuert nur Anlagen seines eigenen Schaltschranks (FA-208)", async () => {
    const message = await failure(
      asTenant(database, database.tenantA, async (client) => {
        const otherCabinet = await insertId(
          client,
          "insert into control_cabinet (tenant_id, building_group_id, first_plant, suffix, name) values ($1, $2, 1111, 2, 'Anderer')",
          [database.tenantA, structureA.buildingGroupId],
        );
        const plant = await insertId(
          client,
          "insert into plant (tenant_id, building_group_id, control_cabinet_id, code, name) values ($1, $2, $3, 4211, 'Sanitär')",
          [database.tenantA, structureA.buildingGroupId, otherCabinet],
        );
        await client.query(
          "insert into controller_plant (tenant_id, controller_id, plant_id, control_cabinet_id) values ($1, $2, $3, $4)",
          [database.tenantA, structureA.controllerId, plant, otherCabinet],
        );
      }),
    );
    expect(message).toMatch(/controller_plant_controller_fk/);
  });

  test("die Anwendung kann Audit-Einträge nicht rückdatieren (FA-704)", async () => {
    await asTenant(database, database.tenantA, (client) =>
      client.query(
        "insert into audit_log (tenant_id, entity, operation, at) values ($1, 'test', 'create', '2000-01-01')",
        [database.tenantA],
      ),
    );
    const { rows } = await database.admin.query<{ recent: boolean }>(
      "select at > now() - interval '1 hour' as recent from audit_log where entity = 'test'",
    );
    expect(rows[0]?.recent).toBe(true);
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
      const device = await seedFieldDevice(client, tenantC, ids);
      // Projektvorlage mit Revision, die ein Gerät nutzt (ADR 0006).
      const project = await insertId(
        client,
        "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Werft', '2026-01-01', '2026-12-31')",
        [tenantC],
      );
      const template = await insertId(
        client,
        `insert into project_template (tenant_id, project_id, pattern, variant, title, system_part, apparatus, position, objects)
         values ($1, $2, 'AaaPueNN', 2, 'Pumpe', 'Aaa', 'Pue', 'NN', '[]')`,
        [tenantC, project],
      );
      await client.query(
        "insert into project_template_revision (tenant_id, project_template_id, revision, title, objects) values ($1, $2, 1, 'Pumpe', '[]')",
        [tenantC, template],
      );
      await client.query("update field_device set project_template_id = $1 where id = $2", [
        template,
        device,
      ]);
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
      templates: string;
      audit: string;
    }>(
      `select (select count(*) from tenant where id = $1) as tenants,
              (select count(*) from building_group where tenant_id = $1) as groups,
              (select count(*) from project_template where tenant_id = $1) as templates,
              (select count(*) from audit_log where tenant_id = $1) as audit`,
      [tenantC],
    );
    expect(remaining.rows[0]).toEqual({ tenants: "0", groups: "0", templates: "0", audit: "1" });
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
          and c.relname <> 'outbox_state'
          -- Konten von Better Auth sind mandantenübergreifend (ADR 0003).
          and c.relname not like 'auth\\_%'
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
          and exists (select 1 from pg_attribute t where t.attrelid = con.confrelid and t.attname = 'tenant_id')
          and not exists (
            select 1 from pg_attribute a
             where a.attrelid = con.conrelid and a.attnum = any (con.conkey) and a.attname = 'tenant_id')`,
    );
    expect(rows.map((row) => row.name)).toEqual([]);
  });

  test("Rechte der Anwendung je Tabelle entsprechen der Liste", async () => {
    const { rows } = await database.admin.query<{ table: string; privileges: string }>(
      `select c.relname as table,
              concat_ws(',',
                case when has_table_privilege('infralink_app', c.oid, 'SELECT') then 'S' end,
                case when has_table_privilege('infralink_app', c.oid, 'INSERT') then 'I' end,
                case when has_table_privilege('infralink_app', c.oid, 'UPDATE') then 'U' end,
                case when has_table_privilege('infralink_app', c.oid, 'DELETE') then 'D' end) as privileges
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r'`,
    );
    const exceptions = new Map([
      ["tenant", "S,U"],
      ["audit_log", "S,I"],
      ["domain_event", "S,I"],
      ["outbox_state", "S"],
      // Revisionen sind unveränderlich (FA-703).
      ["controller_revision", "S,I"],
      // FA-801: Nur Planstand, Verknüpfungen und Version sind änderbar.
      ["project_schematic", "S,I"],
      // FA-815: Ergänzen statt Ändern einer veröffentlichten Fassung.
      ["label_profile", "S,I"],
      // FA-823 · Instanzbelege bleiben unveränderlich.
      ["instance_import", "S,I"],
      // FA-824 · Lieferungen bleiben unveränderlich.
      ["ede_delivery", "S,I"],
      // FA-824 · Freigaben bleiben unveränderlich.
      ["ede_approval", "S,I"],
      // FA-825 · GMS-Vergleiche bleiben unveränderlich.
      ["ede_comparison", "S,I"],
      // FA-826 · Pilotaufträge und Folgeeinträge bleiben unveränderlich.
      ["pilot_entry", "S,I"],
      ["acceptance_entry", "S,I"],
      ["inspection_photo", "S,I"],
      ["inspection_round", "S,I"],
      ["customer_offer", "S,I"],
      ["cost_estimate", "S,I"],
      ["price_book", "S,I"],
      ["material_report", "S,I"],
      ["article", "S,I"],
      ["sps_handover", "S,I"],
      ["function_report", "S,I"],
      ["function_block", "S,I"],
      ["hardware_reduction", "S,I"],
      ["hardware_plan", "S,I"],
    ]);
    const wrong = rows.filter((row) => row.privileges !== (exceptions.get(row.table) ?? "S,I,U,D"));
    expect(wrong).toEqual([]);
  });

  test("die Anwendung liest keine Sequenzstände", async () => {
    const { rows } = await database.admin.query<{ readable: boolean }>(
      "select bool_or(has_sequence_privilege('infralink_app', c.oid, 'SELECT')) as readable from pg_class c where c.relkind = 'S'",
    );
    expect(rows[0]?.readable).toBe(false);
  });
});
