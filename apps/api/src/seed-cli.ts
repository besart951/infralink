import "reflect-metadata";
import type { Server } from "node:http";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import pg from "pg";
import type { z } from "zod";
import { AppModule } from "./app.module.ts";
import { readSettings } from "./config/app-settings.ts";
import { createTenant } from "./db/bootstrap.ts";
import { configureApp, configureCors } from "./http/configure-app.ts";
import type { Mail, Mailer } from "./mail/mailer.ts";
import { catalogImportReportSchema, catalogVersionSchema } from "./catalog/catalog.schemas.ts";
import { developmentNameChoices } from "./imports/development-b5-choices.ts";
import { b5ImportReportSchema, importReportSchema } from "./imports/imports.schemas.ts";
import { projectSchema } from "./structure/structure.schemas.ts";

/**
 * Lokale Entwicklungsdaten (nur Entwicklung, nie gegen Produktion): Mandant mit Mandanten-Admin anlegen und die
 * Excel-Dateien über dieselben Endpunkte laden, die die Oberfläche nutzt. Reihenfolge wie im Betrieb:
 * Mastervorlage (Kataloge B2–B4, veröffentlicht), Anlagedatenbank (optional), Projekt, fertige B5-Objektliste.
 * Die Dateien bleiben, wo sie sind; nichts davon gehört ins Repository (AGENTS.md).
 *
 *   vp run --filter @infralink/api seed -- --master "C:\…\Beilage B5 … V2.2.3.xlsm" \
 *     --b5 "C:\…\Beispiel_fertige_Objekliste.xlsm" [--plants "C:\…\Anlagedatenbank.xlsm"]
 *
 * Das angegebene Konto (--email) hat Vorrang vor dem lokalen Entwicklungskonto (FA-103).
 * Ohne beide Angaben gilt admin@example.ch.
 */

class CapturingMailer implements Mailer {
  private readonly sent: Array<Mail> = [];

  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }

  linkTo(email: string, origin: string): string | undefined {
    const mail = this.sent.findLast((entry) => entry.to === email);
    return mail?.text.split("\n").find((line) => line.startsWith(origin));
  }
}

// «vp run … seed -- --master …» reicht das Trennzeichen «--» mit durch.
const argv = process.argv.slice(2);
const { values } = parseArgs({
  args: argv[0] === "--" ? argv.slice(1) : argv,
  options: {
    master: { type: "string" },
    b5: { type: "string" },
    plants: { type: "string" },
    "accept-name-changes": { type: "boolean", default: false },
    email: { type: "string" },
    name: { type: "string", default: "Admin Entwicklung" },
    tenant: { type: "string", default: "Flughafen Zürich AG" },
    company: { type: "string", default: "FZAG MTE" },
    project: { type: "string", default: "Referenzprojekt 228 1111 00" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const ownerUrl = process.env["MIGRATION_DATABASE_URL"];
if (ownerUrl === undefined || ownerUrl === "") {
  fail("MIGRATION_DATABASE_URL fehlt (siehe .env.example).");
}
if (process.env["NODE_ENV"] === "production") {
  fail("Die Entwicklungsdaten sind nur für die lokale Entwicklung gedacht.");
}
if (values.master === undefined || values.b5 === undefined) {
  fail("Angaben --master (Mastervorlage) und --b5 (fertige Objektliste) fehlen.");
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

const settings = readSettings(process.env);
const email = (values.email ?? settings.developmentLoginEmail ?? "admin@example.ch")
  .trim()
  .toLowerCase();

// 1. Mandant und Admin mit der Eigentümerrolle, wie tenant-cli im Betrieb.
const pool = new pg.Pool({ connectionString: ownerUrl, max: 1 });
let created: Awaited<ReturnType<typeof createTenant>>;
try {
  created = await createTenant(pool, {
    tenant: values.tenant,
    company: values.company,
    email,
    name: values.name,
  });
} finally {
  await pool.end();
}
if (!created.ok) {
  fail(
    created.error.code === "TENANT_EXISTS"
      ? `Mandant «${values.tenant}» besteht schon. Für einen Neuanfang: docker compose down -v, dann migrieren.`
      : `Angabe --${created.error.field} fehlt oder ist ungültig.`,
  );
}
const tenantId = created.value.tenantId;
say(`Mandant «${values.tenant}» mit Admin ${email} angelegt.`);

// 2. API im Prozess starten; der Anmeldelink bleibt im Speicher statt im Log.
const mailer = new CapturingMailer();
const app: INestApplication<Server> = await NestFactory.create(
  AppModule.register({ settings, mailer }),
  {
    logger: ["error"],
    bodyParser: false,
  },
);
configureApp(app);
configureCors(app, settings.webOrigin);
await app.listen(0, "127.0.0.1");
const address = app.getHttpServer().address();
const port = typeof address === "object" && address !== null ? address.port : 0;
const api = `http://127.0.0.1:${port}`;
let cookie = "";

async function call<T>(schema: z.ZodType<T>, path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Origin", settings.webOrigin);
  headers.set("X-Tenant-Id", tenantId);
  headers.set("Cookie", cookie);
  const response = await fetch(`${api}${path}`, { ...init, headers });
  const text = await response.text();
  if (!response.ok) {
    fail(`${init.method ?? "GET"} ${path}: ${response.status} ${text}`);
  }
  return schema.parse(JSON.parse(text));
}

/** JSON-Körper der wenigen Anfragen dieses Skripts. */
type Body = { readonly [key: string]: string | number };

function post<T>(schema: z.ZodType<T>, path: string, body: Body): Promise<T> {
  return call(schema, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function upload<T>(
  schema: z.ZodType<T>,
  path: string,
  file: string,
  label?: string,
  choices?: ReturnType<typeof developmentNameChoices>,
): Promise<T> {
  const form = new FormData();
  form.append("file", new Blob([await readFile(file)]), basename(file));
  if (label !== undefined) {
    form.append("label", label);
  }
  if (choices !== undefined) {
    form.append("choices", JSON.stringify(choices));
  }
  return call(schema, path, { method: "POST", body: form });
}

try {
  await fetch(`${api}/api/auth/sign-in/magic-link`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: settings.webOrigin },
    body: JSON.stringify({ email, callbackURL: settings.webOrigin }),
  });
  const link = mailer.linkTo(email, settings.authUrl);
  if (link === undefined) {
    fail("Kein Anmeldelink erhalten.");
  }
  const url = new URL(link);
  const verified = await fetch(`${api}${url.pathname}${url.search}`, { redirect: "manual" });
  cookie = verified.headers
    .getSetCookie()
    .map((entry) => entry.split(";")[0] ?? "")
    .join("; ");

  // 3. Mastervorlage importieren und veröffentlichen (Kataloge B2–B4, Vorlagen).
  const master = values.master;
  const catalog = await upload(
    catalogImportReportSchema,
    "/catalog-imports",
    master,
    basename(master, ".xlsm"),
  );
  if (catalog.version === null) {
    fail("Mastervorlage ohne Entwurf.");
  }
  await post(catalogVersionSchema, `/catalog-versions/${catalog.version.id}/publish`, {
    version: catalog.version.version,
  });
  say(`Mastervorlage veröffentlicht (${catalog.counts.templates} Vorlagen).`);

  // 4. Anlagedatenbank (optional): Gebäudegruppen, Schaltschränke, Anlagen, Räume.
  if (values.plants !== undefined) {
    const path = "/imports/plant-database";
    const report = await upload(importReportSchema, path + "/preview", values.plants);
    const plants = await upload(
      importReportSchema,
      path + "?checksum=" + report.checksum,
      values.plants,
    );
    say(
      `Anlagedatenbank übernommen: ${plants.summary.cabinets.create} Schaltschränke, ` +
        `${plants.summary.plants.create} Anlagen neu.`,
    );
  }

  // 5. Projekt und fertige B5-Objektliste mit Prüfbericht.
  const year = new Date().getFullYear();
  const project = await post(projectSchema, "/projects", {
    name: values.project,
    startDate: `${year}-01-01`,
    endDate: `${year + 1}-12-31`,
  });
  const b5 = values.b5;
  const preview = await upload(
    b5ImportReportSchema,
    `/projects/${project.id}/imports/b5/preview`,
    b5,
  );
  if (preview.blockers.length > 0) {
    fail(`B5-Import blockiert: ${preview.blockers.join("; ")}`);
  }
  const choices = developmentNameChoices(preview);
  const changes = Object.keys(choices.fields).length;
  if (changes > 0) {
    say(
      `${changes} abweichende Objektnamen. ${values["accept-name-changes"] ? "Zielnamen für Entwicklungsdaten bestätigt." : "Betroffene Feldgeräte werden ausgelassen. Zuordnungen im B5-Dialog prüfen."}`,
    );
  }
  const applied = await upload(
    b5ImportReportSchema,
    `/projects/${project.id}/imports/b5?checksum=${preview.checksum}`,
    b5,
    undefined,
    values["accept-name-changes"] ? choices : { ...choices, fields: {} },
  );
  say(
    `B5-Objektliste ${applied.cabinet} übernommen: ${applied.applied?.objects ?? 0} Objekte, ${applied.applied?.skipped.length ?? 0} Feldgeräte ausgelassen, ` +
      `${applied.issues.length} Befunde im Prüfbericht.`,
  );
  say(
    `Fertig. Für die manuelle Anmeldung ${settings.webOrigin}/anmelden öffnen und mit ${email} anmelden.`,
  );
} finally {
  await app.close();
}
