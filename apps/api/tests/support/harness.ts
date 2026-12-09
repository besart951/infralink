import type { Server } from "node:http";
import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { expect } from "vite-plus/test";
import writeXlsxFile from "write-excel-file/node";
import { AppModule } from "../../src/app.module.ts";
import { readSettings } from "../../src/config/app-settings.ts";
import { configureApp, configureCors } from "../../src/http/configure-app.ts";
import type { Mail, Mailer } from "../../src/mail/mailer.ts";
import type { TestDatabase } from "../db/database.fixture.ts";
import { insertId, startTestDatabase } from "../db/database.fixture.ts";

/** Gemeinsamer Aufbau der Integrationstests: echtes PostgreSQL, App mit Magic-Link-Anmeldung. */

export const WEB_ORIGIN = "http://localhost:5173";
const AUTH_URL = "http://localhost:3000";

class RecordingMailer implements Mailer {
  readonly sent: Array<Mail> = [];

  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
  }

  lastLinkTo(email: string): string {
    const mail = this.sent.findLast((entry) => entry.to === email);
    const link = mail?.text.split("\n").find((line) => line.startsWith(AUTH_URL));
    if (link === undefined) {
      throw new Error(`Kein Anmeldelink an ${email}`);
    }
    const url = new URL(link);
    return `${url.pathname}${url.search}`;
  }
}

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

/** JSON-Anfragekörper. */
export type JsonBody = { readonly [key: string]: Json };

export type Harness = {
  readonly database: TestDatabase;
  readonly app: INestApplication;
  readonly tenant: string;
  member(type: "owner" | "planner" | "contractor", email: string): Promise<string>;
  signIn(email: string): Promise<TestAgent>;
  /** Sitzungs-Cookie eines angemeldeten Kontos, z. B. für die WebSocket-Verbindung. */
  cookieOf(email: string): string;
  /** Adresse des laufenden Servers für WebSocket-Tests. */
  readonly baseUrl: string;
  call(
    agent: TestAgent,
    verb: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    body?: JsonBody,
  ): request.Test;
  upload(agent: TestAgent, path: string, file: Buffer, label?: string): request.Test;
  stop(): Promise<void>;
};

export async function startHarness(): Promise<Harness> {
  const database = await startTestDatabase();
  const tenant = database.tenantA;
  const mailer = new RecordingMailer();
  const settings = readSettings({
    DATABASE_URL: database.appUrl,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    BETTER_AUTH_URL: AUTH_URL,
    WEB_ORIGIN,
  });
  const app: INestApplication<Server> = await NestFactory.create(
    AppModule.register({ settings, mailer }),
    {
      logger: false,
      bodyParser: false,
      abortOnError: false,
    },
  );
  configureApp(app);
  configureCors(app, WEB_ORIGIN);
  await app.init();
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  const cookies = new Map<string, string>();
  return {
    baseUrl: `127.0.0.1:${port}`,
    cookieOf(email) {
      const cookie = cookies.get(email);
      if (cookie === undefined) {
        throw new Error(`${email} ist nicht angemeldet`);
      }
      return cookie;
    },
    database,
    app,
    tenant,
    async member(type, email) {
      const company = await insertId(
        database.admin,
        "insert into company (tenant_id, name, type) values ($1, $2, $3)",
        [tenant, `Firma ${email}`, type],
      );
      const user = await insertId(
        database.admin,
        "insert into auth_user (name, email, email_verified) values ($1, $2, true)",
        [email, email],
      );
      await database.admin.query(
        "insert into tenant_member (tenant_id, user_id, company_id, display_name, is_admin) values ($1, $2, $3, $4, false)",
        [tenant, user, company, email],
      );
      return user;
    },
    async signIn(email) {
      const agent = request.agent(app.getHttpServer());
      await agent
        .post("/api/auth/sign-in/magic-link")
        .set("Origin", WEB_ORIGIN)
        .send({ email, callbackURL: WEB_ORIGIN });
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
      const verified = await agent.get(mailer.lastLinkTo(email));
      expect(verified.status).toBe(302);
      const setCookie: unknown = verified.headers["set-cookie"];
      if (Array.isArray(setCookie)) {
        cookies.set(email, setCookie.map((entry) => String(entry).split(";")[0] ?? "").join("; "));
      }
      return agent;
    },
    call(agent, verb, path, body) {
      const pending = agent[verb](path).set("X-Tenant-Id", tenant);
      return body === undefined ? pending : pending.send(body);
    },
    upload(agent, path, file, label) {
      const pending = agent
        .post(path)
        .set("X-Tenant-Id", tenant)
        .attach("file", file, "master.xlsm");
      return label === undefined ? pending : pending.field("label", label);
    },
    async stop() {
      await app.close();
      await database.stop();
    },
  };
}

type Cells = Readonly<Record<string, string>>;

/** Zeile mit Werten in benannten Spalten, z. B. `row({ B: "…", AL: "AO01" })`. */
export function row(cells: Cells): Array<string> {
  const result: Array<string> = [];
  for (const [letters, value] of Object.entries(cells)) {
    let index = 0;
    for (const letter of letters) {
      index = index * 26 + (letter.codePointAt(0) ?? 64) - 64;
    }
    result[index - 1] = value;
  }
  return Array.from(result, (cell) => cell ?? "");
}

function sheet(name: string, data: Array<Array<string>>) {
  return { sheet: name, data };
}

/** Mastervorlage im Aufbau der Beilage B5 mit den angegebenen Definitions- und Hierarchiezeilen. */
export async function masterWorkbook(content: {
  readonly definition: Array<Array<string>>;
  readonly systemParts: ReadonlyArray<readonly [string, string]>;
  readonly apparatus: ReadonlyArray<readonly [string, string]>;
  readonly hierarchy: Array<Array<string>>;
}): Promise<Buffer> {
  const names = Math.max(content.systemParts.length, content.apparatus.length);
  return writeXlsxFile([
    sheet("Definition AT Funktionen", [
      row({ B: "BACnet Object Name", C: "Description", AL: "Adresse", AT: "Bemerkungen" }),
      ...content.definition,
    ]),
    sheet("Beilage B2 | Zustandtexte", [
      row({ B: "Ref. Nummer" }),
      row({ B: "1001", C: "Aus", D: "Ein" }),
      row({ B: "1002", C: "Ausgeloest", D: "Normal" }),
    ]),
    sheet("Beilage B3 | Meldeklassen", [
      row({ C: "NC" }),
      row({ B: "Störungen Prio. 2", C: "98", E: "Störungen Prio. 2" }),
      row({ B: "Info", C: "100", E: "Info" }),
    ]),
    sheet("Beilage B4 | Bezeichnung", [
      row({ B: "Abk. (19-21)", E: "Abk. (22-24)" }),
      ...Array.from({ length: names }, (_, index) =>
        row({
          B: content.systemParts[index]?.[0] ?? "",
          C: content.systemParts[index]?.[1] ?? "",
          E: content.apparatus[index]?.[0] ?? "",
          F: content.apparatus[index]?.[1] ?? "",
        }),
      ),
    ]),
    sheet("Abgleich_Hierarchie B4", content.hierarchy),
  ]).toBuffer();
}
