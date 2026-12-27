import { createHash } from "node:crypto";
import { createReadStream, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { fileURLToPath } from "node:url";
import { validJournal } from "./migration-journal.ts";

const MIGRATIONS_FOLDER = ["../../drizzle", "../drizzle"]
  .map((relative) => fileURLToPath(new URL(relative, import.meta.url)))
  .find((folder) => existsSync(`${folder}/meta/_journal.json`));

const checksum = z.string().regex(/^[a-f0-9]{64}$/);
const verified = z.strictObject({
  target: z.string(),
  from: z.string().regex(/^\d{4}$/),
  snapshot: checksum,
  savedAt: z.int().positive(),
  verifiedAt: z.int().positive(),
  digest: checksum,
});

type MigrationRequest = {
  readonly target: string;
  readonly from: string;
  readonly check?: boolean;
  readonly proof?: string | undefined;
  readonly backup?: string | undefined;
  readonly snapshot?: string | undefined;
  readonly appPassword?: string | undefined;
  readonly maintenancePassword?: string | undefined;
};

async function applyPasswords(client: pg.Client, request: MigrationRequest) {
  for (const [role, password] of [
    ["infralink_app", request.appPassword],
    ["infralink_maintenance", request.maintenancePassword],
  ] as const) {
    if (password) {
      await client.query(
        "alter role " + role + " login password " + client.escapeLiteral(password),
      );
    }
  }
}
async function readProof(request: MigrationRequest) {
  if (!request.proof) {
    return;
  }
  try {
    const pipe = request.proof === "-";
    const input = readFileSync(pipe ? 0 : request.proof, "utf8");
    const parsed = verified.safeParse(JSON.parse(input.replace(/^\uFEFF/, "")));
    if (!parsed.success) {
      return;
    }
    const proof = parsed.data;
    const now = Date.now();
    if (
      proof.verifiedAt > now ||
      proof.savedAt > proof.verifiedAt ||
      now - proof.savedAt >= 86_400_000 ||
      proof.from !== request.from ||
      proof.target !== request.target
    ) {
      return;
    }
    // Die Bereitstellung übergibt die unabhängige Snapshot-ID des Speichervorgangs.
    if (pipe) {
      return !request.backup && proof.snapshot === request.snapshot ? proof : undefined;
    }
    if (!request.backup || request.snapshot !== undefined) {
      return;
    }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(request.backup)) {
      if (!Buffer.isBuffer(chunk)) {
        return;
      }
      hash.update(chunk);
    }
    return proof.snapshot === hash.digest("hex") ? proof : undefined;
  } catch {
    // Fehlende, unlesbare und ungültige Nachweise enthalten potentiell vertrauliche Angaben.
    return;
  }
}

function validFiles(folder: string) {
  try {
    const files = readdirSync(folder).filter((file) => file.endsWith(".sql"));
    return validJournal(
      JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")),
      files,
    );
  } catch {
    return false;
  }
}

// Ältere Windows-Arbeitskopien enthielten CRLF. Drizzle protokolliert die Dateibytes.
function matchesScript(
  entry: ReturnType<typeof readMigrationFiles>[number] | undefined,
  hash: string,
) {
  if (!entry) {
    return false;
  }
  if (entry.hash === hash) {
    return true;
  }
  const script = entry.sql.join("--> statement-breakpoint");
  return ["\n", "\r\n"].some(
    (eol) => createHash("sha256").update(script.replaceAll(/\r?\n/g, eol)).digest("hex") === hash,
  );
}

async function updateExisting(
  client: pg.Client,
  request: MigrationRequest,
  migrationsFolder: string,
) {
  if (!/^\d{4}$/.test(request.from)) {
    return { ok: false, error: "Ausgangsstand prüfen." } as const;
  }
  const migrations = readMigrationFiles({ migrationsFolder });
  const count = Number(request.from) + 1;
  const proof = request.check ? undefined : await readProof(request);
  if (!request.check && !proof) {
    return { ok: false, error: "Passender Sicherungsnachweis fehlt." } as const;
  }
  return drizzle(client).transaction(async (tx) => {
    if (proof) {
      await client.query("set local lock_timeout='10s'");
      const locks = await client.query<{ tables: string }>(
        `select string_agg(format('%I.%I',schemaname,tablename), ', ' order by schemaname,tablename) as tables from pg_tables where schemaname in ('public','drizzle')`,
      );
      // Ausschliesslich serverseitig maskierte Bezeichner.
      await client.query("lock table " + locks.rows[0]?.tables + " in share mode");
    }
    const history = await client.query<{ created_at: string; hash: string }>(
      "select created_at,hash from drizzle.__drizzle_migrations order by id",
    );
    if (
      history.rows.length !== count ||
      history.rows.some(
        (r, i) =>
          !matchesScript(migrations[i], r.hash) ||
          r.created_at !== String(migrations[i]?.folderMillis),
      )
    ) {
      return { ok: false, error: "Ausgangsstand oder Migrationsjournal passt nicht." } as const;
    }
    if (!proof) {
      return { ok: true } as const;
    }
    await client.query("set local timezone='UTC'; set local datestyle='ISO, MDY'");
    const query = readFileSync(join(migrationsFolder, "..", "migration-proof.sql"), "utf8");
    const matches = async () =>
      (await client.query<{ digest: string }>(query)).rows[0]?.digest === proof.digest;
    const mismatch = {
      ok: false,
      error: "Der aktuelle Datenstand weicht von der Rücksicherung ab.",
    } as const;
    if (!(await matches())) {
      return mismatch;
    }
    // LOCK TABLE erfasst keine Sequenzen. Die erneute Angabe desselben Eigentümers
    // sperrt nextval bis zum Commit, ohne die Sequenz neu zu starten (T-31).
    // Erst nach dem erfolgreichen Vergleich sperren, dann eine parallele Änderung erkennen.
    const sequences = await client.query<{ name: string; owned: boolean }>(`
      select format('%I.%I',schemaname,sequencename) as name, sequenceowner = current_user as owned
        from pg_sequences where schemaname in ('public','drizzle') order by schemaname,sequencename`);
    for (const sequence of sequences.rows) {
      if (!sequence.owned) {
        return mismatch;
      }
      await client.query("alter sequence " + sequence.name + " owner to current_user");
    }
    if (!(await matches())) {
      return mismatch;
    }
    // Die Sperren müssen über die Prüfung bis zum Commit gelten. Drizzles eigener Migrator
    // startet eine eigene Transaktion, deshalb den geprüften Rest des Journals hier einspielen.
    for (const entry of migrations.slice(count)) {
      for (const stmt of entry.sql) {
        await tx.execute(sql.raw(stmt));
      }
      await tx.execute(
        sql`insert into drizzle.__drizzle_migrations (hash,created_at) values (${entry.hash},${entry.folderMillis})`,
      );
    }
    await applyPasswords(client, request);
    return { ok: true } as const;
  });
}
export async function runMigrations(connectionString: string, request: MigrationRequest) {
  const targetError = {
    ok: false,
    error: "Das konfigurierte Ziel stimmt nicht mit --target überein.",
  } as const;
  const url = URL.parse(connectionString);
  if (!url) {
    return targetError;
  }
  const port = Number(url.port || 5432);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    port < 1 ||
    port > 65_535 ||
    !url.hostname ||
    !url.username ||
    url.search ||
    url.hash ||
    !/^\/[a-zA-Z0-9_-]+$/.test(url.pathname) ||
    url.hostname + ":" + (url.port || "5432") + url.pathname !== request.target
  ) {
    return targetError;
  }
  let user: string;
  let password: string;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
  } catch {
    return targetError;
  }
  if (!MIGRATIONS_FOLDER || !validFiles(MIGRATIONS_FOLDER)) {
    return {
      ok: false,
      error: "Ausgeliefertes Migrationsjournal unvollständig oder fehlerhaft.",
    } as const;
  }
  const client = new pg.Client({
    host: url.hostname.replaceAll(/^\[|\]$/g, ""),
    port,
    database: url.pathname.slice(1),
    user,
    password,
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
    const lock = await client.query<{ locked: boolean }>(
      "select pg_try_advisory_lock(463723, 92) as locked",
    );
    if (!lock.rows[0]?.locked) {
      return { ok: false, error: "Eine andere Migration läuft bereits." } as const;
    }
    const context = await client.query<{
      name: string;
      owner: boolean;
      empty: boolean;
      supported: boolean;
    }>(`
   select current_database() as name, datdba=session_user::regrole as owner,
   not exists(select from pg_namespace where nspname not in ('public','information_schema','drizzle') and left(nspname,3)<>'pg_')
   and not exists(select from pg_largeobject_metadata)
   and not exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname in ('public','drizzle') and (c.relkind in ('m','f','p') or (c.relkind in ('r','S') and c.relowner<>datdba))) as supported,
   not exists(select from pg_namespace where nspname not in ('public','information_schema') and left(nspname,3)<>'pg_')
   and not exists(select from pg_class where relnamespace='public'::regnamespace)
   and not exists(select from pg_proc where pronamespace='public'::regnamespace)
   and not exists(select from pg_type where typnamespace='public'::regnamespace)
   and not exists(select from pg_largeobject_metadata)
   and to_regrole('infralink_app') is null and to_regrole('infralink_maintenance') is null as empty
   from pg_database where datname=current_database()`);
    const current = context.rows[0];
    if (!current?.owner || current.name !== url.pathname.slice(1)) {
      return { ok: false, error: "Datenbankname oder Eigentümer stimmt nicht." } as const;
    }
    if (!current.supported) {
      return {
        ok: false,
        error: "Fremdes Schema, unvollständige Sicherungsabdeckung oder abweichende Eigentümer.",
      } as const;
    }
    if (request.from !== "empty") {
      return await updateExisting(client, request, MIGRATIONS_FOLDER);
    }
    if (!current.empty) {
      return { ok: false, error: "Erstinstallation nur auf leerer Datenbank." } as const;
    }
    if (request.check) {
      return { ok: true } as const;
    }
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
    await applyPasswords(client, request);
    return { ok: true } as const;
  } finally {
    await client.end();
  }
}
