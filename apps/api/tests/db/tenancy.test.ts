import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { inTenantTransaction } from "../../src/db/tenant-transactions.ts";
import { auditLog, buildingGroups, domainEvents } from "../../src/db/schema/index.ts";
import { BuildingGroupRepository } from "../../src/structure/building-group.repository.ts";
import type { TestDatabase } from "./database.fixture.ts";
import { startTestDatabase } from "./database.fixture.ts";

let database: TestDatabase;

/** Drizzle verpackt Treiberfehler; die Meldung von PostgreSQL steckt in `cause`. */
async function postgresError(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error: unknown) {
    let current: unknown = error;
    const messages: Array<string> = [];
    while (current instanceof Error) {
      messages.push(current.message);
      current = current.cause;
    }
    return messages.join(" | ");
  }
  return "kein Fehler";
}
const repository = new BuildingGroupRepository();

beforeAll(async () => {
  database = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await database.stop();
});

describe("Mandantentrennung mit Row Level Security (FA-101, T-10)", () => {
  test("Mandant B sieht die Gebäudegruppe von Mandant A nicht", async () => {
    const { db } = database.app;
    const created = await inTenantTransaction(db, database.tenantA, (tx) =>
      repository.create(
        tx,
        { tenantId: database.tenantA, actorId: undefined },
        { number: 228, name: "Busgate Süd" },
      ),
    );
    expect(created.ok).toBe(true);

    const seenByA = await inTenantTransaction(db, database.tenantA, (tx) => repository.list(tx));
    const seenByB = await inTenantTransaction(db, database.tenantB, (tx) => repository.list(tx));
    expect(seenByA.map((row) => row.number)).toEqual([228]);
    expect(seenByB).toEqual([]);
  });

  test("ohne gesetzte Mandanten-ID liefert jede Abfrage nichts", async () => {
    const rows = await database.app.db.select().from(buildingGroups);
    expect(rows).toEqual([]);
  });

  test("Schreiben für einen fremden Mandanten wird abgewiesen", async () => {
    expect(
      await postgresError(
        inTenantTransaction(database.app.db, database.tenantB, (tx) =>
          tx
            .insert(buildingGroups)
            .values({ tenantId: database.tenantA, number: 131, name: "Fremd" }),
        ),
      ),
    ).toMatch(/row-level security/);
  });
});

describe("Repository mit optimistischer Sperre, Outbox und Audit-Log", () => {
  test("Umbenennen erhöht die Version und schreibt Ereignis und Audit in derselben Transaktion", async () => {
    const { db } = database.app;
    const actor = { tenantId: database.tenantA, actorId: undefined };
    const created = await inTenantTransaction(db, database.tenantA, (tx) =>
      repository.create(tx, actor, { number: 131, name: "Dock A" }),
    );
    if (!created.ok) {
      throw new Error("Anlegen fehlgeschlagen");
    }
    const renamed = await inTenantTransaction(db, database.tenantA, (tx) =>
      repository.rename(tx, actor, created.value.id, created.value.version, "Dock A Nord"),
    );
    expect(renamed.ok && renamed.value.version).toBe(2);

    const events = await inTenantTransaction(db, database.tenantA, (tx) =>
      tx
        .select()
        .from(domainEvents)
        .where(sql`${domainEvents.entityId} = ${created.value.id}`),
    );
    expect(events.map((event) => [event.operation, event.changedFields])).toEqual([
      ["create", ["number", "name"]],
      ["update", ["name"]],
    ]);
    const audit = await inTenantTransaction(db, database.tenantA, (tx) =>
      tx
        .select()
        .from(auditLog)
        .where(sql`${auditLog.entityId} = ${created.value.id}`),
    );
    expect(audit.at(-1)?.oldValues).toEqual({ name: "Dock A" });
    expect(audit.at(-1)?.newValues).toEqual({ name: "Dock A Nord" });
  });

  test("veraltete Version ergibt VERSION_CONFLICT statt stillem Überschreiben (FA-708)", async () => {
    const { db } = database.app;
    const actor = { tenantId: database.tenantA, actorId: undefined };
    const created = await inTenantTransaction(db, database.tenantA, (tx) =>
      repository.create(tx, actor, { number: 132, name: "Dock B" }),
    );
    if (!created.ok) {
      throw new Error("Anlegen fehlgeschlagen");
    }
    await inTenantTransaction(db, database.tenantA, (tx) =>
      repository.rename(tx, actor, created.value.id, 1, "Erster"),
    );
    const second = await inTenantTransaction(db, database.tenantA, (tx) =>
      repository.rename(tx, actor, created.value.id, 1, "Zweiter"),
    );
    expect(second).toEqual({
      ok: false,
      error: { code: "VERSION_CONFLICT", id: created.value.id, expected: 1 },
    });
  });

  test("doppelte Nummer ergibt DUPLICATE (PR-09)", async () => {
    const result = await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
      repository.create(
        tx,
        { tenantId: database.tenantA, actorId: undefined },
        { number: 228, name: "Doppelt" },
      ),
    );
    expect(result).toEqual({
      ok: false,
      error: { code: "DUPLICATE", constraint: "building_group_number_uq" },
    });
  });
});

describe("Audit-Log unveränderlich (FA-704)", () => {
  test("die Anwendung kann Audit-Einträge weder ändern noch löschen", async () => {
    const { db } = database.app;
    expect(
      await postgresError(
        inTenantTransaction(db, database.tenantA, (tx) =>
          tx.execute(sql`update audit_log set operation = 'x'`),
        ),
      ),
    ).toMatch(/permission denied/);
    expect(
      await postgresError(
        inTenantTransaction(db, database.tenantA, (tx) => tx.execute(sql`delete from audit_log`)),
      ),
    ).toMatch(/permission denied/);
  });
});

describe("Outbox meldet Ereignisse nach dem Commit (FA-707)", () => {
  test("LISTEN erhält die Ereignisnummer erst nach dem Commit", async () => {
    const client = await database.admin.connect();
    const received: Array<string> = [];
    client.on("notification", (message) => {
      if (message.payload !== undefined) {
        received.push(message.payload);
      }
    });
    await client.query("listen domain_event");
    await inTenantTransaction(database.app.db, database.tenantA, (tx) =>
      repository.create(
        tx,
        { tenantId: database.tenantA, actorId: undefined },
        { number: 133, name: "Dock C" },
      ),
    );
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 200);
    });
    client.release();
    expect(received).toHaveLength(1);
    expect(JSON.parse(received[0] ?? "{}")).toMatchObject({ tenantId: database.tenantA });
  });
});
