import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { expect, test, onTestFinished } from "vite-plus/test";
import { runMigrations } from "../../src/db/migrate.ts";
import { validJournal } from "../../src/db/migration-journal.ts";

const cli = fileURLToPath(new URL("../../src/migrate-cli.ts", import.meta.url));
const password = "guard-test-only";
function run(url: string, args: Array<string>, proof = "", pgPort = "") {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8",
    input: proof,
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: url,
      PGPORT: pgPort,
      APP_DB_PASSWORD: password,
      MAINTENANCE_DB_PASSWORD: "",
    },
  });
}

async function fixture() {
  const box = await new PostgreSqlContainer("postgres:18-alpine").start();
  const url = box.getConnectionUri();
  const admin = new pg.Client({ connectionString: url });
  onTestFinished(async () => {
    try {
      await admin.end();
    } finally {
      await box.stop();
    }
  });
  await admin.connect();
  const target = box.getHost() + ":" + box.getMappedPort(5432) + "/" + box.getDatabase();
  return { url, admin, box, target };
}
test("T-31 #92: Ein falscher Port stoppt vor der ersten Migration und vor dem Rollenwechsel", async () => {
  const { url, admin, box } = await fixture();

  const wrong = run(url, [
    "--target",
    box.getHost() + ":1/" + box.getDatabase(),
    "--from",
    "empty",
  ]);
  expect(wrong.status).toBe(1);
  expect(wrong.stderr).toContain("Ziel");
  expect(wrong.stderr).not.toContain(password);
  const zero = new URL(url);
  zero.port = "0";
  const noFallback = run(
    zero.href,
    ["--target", zero.host + zero.pathname, "--from", "empty", "--check"],
    "",
    String(box.getMappedPort(5432)),
  );
  expect(noFallback.status).toBe(1);
  expect(noFallback.stderr).toContain("Ziel");
  expect(
    (
      await admin.query(
        "select to_regclass('public.tenant') as table_name, to_regrole('infralink_app') as login",
      )
    ).rows,
  ).toEqual([{ table_name: null, login: null }]);
}, 120_000);

test("T-31 #92: Erstinstallation verlangt eine leere Datenbank und aktiviert die Anmeldung nur dort", async () => {
  const { url, admin, target } = await fixture();
  const args = ["--target", target, "--from", "empty"];

  expect(run(url, []).status).toBe(1);
  expect(run("keine-adresse", args).stderr).toContain("Ziel");
  expect(run(url + "?host=localhost", args).status).toBe(1);
  await admin.query("create table sample(id int)");
  expect(run(url, args).status).toBe(1);
  expect((await admin.query("select to_regclass('public.tenant') as t")).rows[0]).toEqual({
    t: null,
  });
  await admin.query("drop table sample");
  expect(run(url, ["--", ...args, "--check"]).status).toBe(0);
  expect((await admin.query("select to_regclass('public.tenant') as t")).rows[0]).toEqual({
    t: null,
  });
  expect(run(url, args).status).toBe(0);
  const login = new URL(url);
  login.username = "infralink_app";
  login.password = password;
  const app = new pg.Client({ connectionString: login.toString() });
  await app.connect();
  try {
    expect((await app.query("select count(*) from tenant")).rows[0]).toEqual({ count: "0" });
  } finally {
    await app.end();
  }
  expect(run(url, args).status).toBe(1);
}, 120_000);

test("T-31 #92: Der Vorabcheck liest den vollständigen Verlauf. Ohne Sicherung bleibt die Anmeldung unverändert", async () => {
  const { url, admin, target } = await fixture();
  const args = ["--target", target, "--from"];

  expect(run(url, [...args, "empty"]).status).toBe(0);
  const original = await admin.query(
    "select rolpassword from pg_authid where rolname='infralink_app'",
  );
  const history = await admin.query<{ hash: string }>(
    "select hash from drizzle.__drizzle_migrations order by created_at",
  );
  const from = String(history.rows.length - 1).padStart(4, "0");
  expect(run(url, [...args, from, "--check"]).status).toBe(0);
  expect(run(url, [...args, "0001", "--check"]).status).toBe(1);
  expect(run(url, [...args, from]).status).toBe(1);
  expect(
    run(url, [...args, from, "--proof", "fehlt.json", "--backup", "fehlt.dump"]).stderr,
  ).toContain("Sicherungsnachweis");
  expect(
    run(url, [...args, from, "--proof", "-", "--snapshot", "1".repeat(64)], "{").stderr,
  ).toContain("Sicherungsnachweis");
  await admin.query("create schema fremd");
  expect(run(url, [...args, from, "--check"]).status).toBe(1);
  await admin.query("drop schema fremd");
  const sql = readFileSync(new URL("../../drizzle/0000_init.sql", import.meta.url), "utf8");
  for (const eol of ["\n", "\r\n"]) {
    const hash = createHash("sha256").update(sql.replaceAll(/\r?\n/g, eol)).digest("hex");
    await admin.query("update drizzle.__drizzle_migrations set hash=$1 where id=1", [hash]);
    expect(run(url, [...args, from, "--check"]).status).toBe(0);
  }
  await admin.query("update drizzle.__drizzle_migrations set hash='changed' where id=1");
  expect(run(url, [...args, from, "--check"]).status).toBe(1);
  expect(
    (await admin.query("select rolpassword from pg_authid where rolname='infralink_app'")).rows[0]
      ?.rolpassword === original.rows[0]?.rolpassword,
  ).toBe(true);
}, 120_000);

test("T-31 #92: Der Sicherungsnachweis gilt nur für dieses Ziel, Journal, Tabellen und Sequenzen", async () => {
  const { url, admin, target } = await fixture();
  const args = ["--target", target, "--from"];

  expect(run(url, [...args, "empty"]).status).toBe(0);
  const from = String(
    Number(
      (await admin.query("select count(*) from drizzle.__drizzle_migrations")).rows[0]?.count,
    ) - 1,
  ).padStart(4, "0");
  const call = (data: typeof proof) =>
    run(url, [...args, from, "--proof", "-", "--snapshot", "1".repeat(64)], JSON.stringify(data));
  const fingerprint = readFileSync(new URL("../../migration-proof.sql", import.meta.url), "utf8");
  await admin.query("set timezone='UTC'");
  const state = async () => String((await admin.query(fingerprint)).rows[0]?.digest);
  const proof = {
    target,
    from,
    snapshot: "1".repeat(64),
    savedAt: Date.now() - 1000,
    verifiedAt: Date.now(),
    digest: await state(),
  };
  expect(call({ ...proof, snapshot: "2".repeat(64) }).status).toBe(1);
  expect(run(url, [...args, from, "--proof", "-"], JSON.stringify(proof)).status).toBe(1);
  expect(call({ ...proof, target: "localhost:1/other" }).status).toBe(1);
  expect(call({ ...proof, from: "0000" }).status).toBe(1);
  expect(call({ ...proof, verifiedAt: 1 }).status).toBe(1);
  expect(call({ ...proof, savedAt: 1 }).status).toBe(1);
  expect(call({ ...proof, savedAt: Date.now() + 1000 }).status).toBe(1);
  const matching = call(proof);
  expect(matching.status, matching.stderr).toBe(0);
  await admin.query("insert into tenant (name,naming_scheme) values ('Kontrolle','{}')");
  expect(call(proof).status).toBe(1);
  const after = { ...proof, digest: await state() };
  await admin.query("select nextval('drizzle.__drizzle_migrations_id_seq')");
  expect(call(after).status).toBe(1);
}, 120_000);

test("T-31 #92: Bestätigte Aktualisierung spielt nur die ausstehenden Migrationen ein und erhält den Mandanten", async () => {
  const { url, admin, target } = await fixture();
  const migrationsFolder = mkdtempSync(join(tmpdir(), "infralink-previous-"));
  try {
    cpSync(new URL("../../drizzle", import.meta.url), migrationsFolder, { recursive: true });
    const journal = join(migrationsFolder, "meta", "_journal.json");
    const manifest: { entries: Array<{ idx: number }> } = JSON.parse(readFileSync(journal, "utf8"));
    manifest.entries.pop();
    writeFileSync(journal, JSON.stringify(manifest));
    await migrate(drizzle(admin), { migrationsFolder });
    await admin.query("insert into tenant (name,naming_scheme) values ('T-31','{}')");
    await admin.query("set timezone='UTC'");
    const from = String(manifest.entries.length - 1).padStart(4, "0");
    const fingerprint = readFileSync(new URL("../../migration-proof.sql", import.meta.url), "utf8");
    const backup = join(migrationsFolder, "source.dump");
    const file = join(migrationsFolder, "proof.json");
    const bytes = "Synthetischer Sicherungsbezug für den CLI-Test";
    writeFileSync(backup, bytes);
    const proof = JSON.stringify({
      target,
      from,
      savedAt: Date.now() - 1000,
      verifiedAt: Date.now(),
      snapshot: createHash("sha256").update(bytes).digest("hex"),
      digest: (await admin.query(fingerprint)).rows[0]?.digest,
    });
    writeFileSync(file, proof);
    const args = ["--target", target, "--from", from, "--proof", file, "--backup", backup];
    writeFileSync(backup, bytes + " falsche Datei");
    expect(run(url, args).status).toBe(1);
    writeFileSync(backup, bytes);
    const result = run(url, args);
    expect(result.status, result.stderr).toBe(0);
    expect(
      (await admin.query("select count(*)::int as n from drizzle.__drizzle_migrations")).rows[0]?.n,
    ).toBe(manifest.entries.length + 1);
    expect((await admin.query("select name from tenant")).rows).toEqual([{ name: "T-31" }]);
    expect(run(url, args, proof).status).toBe(1);
  } finally {
    rmSync(migrationsFolder, { recursive: true, force: true });
  }
}, 120_000);

test("T-31 #92: Auch das auszuliefernde Journal hat keine Lücke oder rückläufige Zeit", () => {
  const a = { idx: 0, when: 5, tag: "0000_null" };
  const b = { idx: 1, when: 6, tag: "0001_eins" };
  const files = ["0000_null.sql", "0001_eins.sql"];
  expect(validJournal({ entries: [a, b] }, files)).toBe(true);
  for (const bad of [
    { ...b, idx: 2 },
    { ...b, when: 5 },
    { ...b, tag: "0003_eins" },
  ]) {
    expect(validJournal({ entries: [a, bad] }, files)).toBe(false);
  }
  expect(validJournal({ entries: [a] }, files)).toBe(false);
  expect(validJournal({ entries: [a, b] }, [files[0] ?? ""])).toBe(false);
});

test("T-31 #92: Paralleles nextval während der Sicherungsprüfung stoppt die Migration", async () => {
  const { url, admin, target } = await fixture();
  expect(run(url, ["--target", target, "--from", "empty"]).status).toBe(0);
  const folder = mkdtempSync(join(tmpdir(), "infralink-proof-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const backup = join(folder, "source.dump");
  const proof = join(folder, "proof.json");
  const from = String(
    Number(
      (await admin.query("select count(*) as n from drizzle.__drizzle_migrations")).rows[0]?.n,
    ) - 1,
  ).padStart(4, "0");
  writeFileSync(backup, "fixture");
  const next = "select nextval('drizzle.__drizzle_migrations_id_seq')";
  await admin.query("begin");
  await admin.query(next);
  const sql = readFileSync(new URL("../../migration-proof.sql", import.meta.url), "utf8");
  writeFileSync(
    proof,
    JSON.stringify({
      target,
      from,
      savedAt: Date.now() - 500,
      verifiedAt: Date.now(),
      snapshot: createHash("sha256").update("fixture").digest("hex"),
      digest: (await admin.query(sql)).rows[0]?.digest,
    }),
  );
  const pending = runMigrations(url, { target, from, proof, backup });
  try {
    await expect
      .poll(
        async () =>
          (
            await admin.query<{ waiting: boolean }>(
              "select exists(select from pg_locks where relation='drizzle.__drizzle_migrations_id_seq'::regclass and not granted) as waiting",
            )
          ).rows[0]?.waiting,
        { timeout: 4500 },
      )
      .toBe(true);
    await admin.query(next);
  } finally {
    await admin.query("rollback");
  }
  expect(await pending).toMatchObject({ ok: false, error: expect.stringContaining("Datenstand") });
}, 120_000);
