import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { AppModule } from "../../src/app.module.ts";
import { readSettings } from "../../src/config/app-settings.ts";
import { configureApp, configureCors } from "../../src/http/configure-app.ts";
import { memberSchema, tenantSchema } from "../../src/tenancy/tenancy.schemas.ts";
import { z } from "zod";
import type { Mail, Mailer } from "../../src/mail/mailer.ts";
import type { TestDatabase } from "../db/database.fixture.ts";
import { insertId, startTestDatabase } from "../db/database.fixture.ts";

const WEB_ORIGIN = "http://localhost:5173";
const AUTH_URL = "http://localhost:3000";

/** Hält versandte Mails fest, statt sie zu senden. */
/** Antwortkörper gegen das Schema der API prüfen, statt `any` weiterzureichen. */
function emailsOf(body: unknown): Array<string> {
  return z
    .array(memberSchema)
    .parse(body)
    .map((member) => member.email)
    .sort();
}

function tenantIdsOf(body: unknown): Array<string> {
  return z
    .array(tenantSchema)
    .parse(body)
    .map((entry) => entry.tenantId)
    .sort();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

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

let database: TestDatabase;
let app: INestApplication;
const mailer = new RecordingMailer();
let tenantA: string;
let tenantB: string;
let ownerCompany: string;
let projectId: string;

async function signIn(email: string): Promise<TestAgent> {
  const agent = request.agent(app.getHttpServer());
  const requested = await agent
    .post("/api/auth/sign-in/magic-link")
    .set("Origin", WEB_ORIGIN)
    .send({ email, callbackURL: WEB_ORIGIN });
  expect(requested.status).toBe(200);
  await sleep(20);
  const verified = await agent.get(mailer.lastLinkTo(email));
  expect(verified.status).toBe(302);
  expect(verified.headers["location"]).toBe(`${WEB_ORIGIN}/`);
  return agent;
}

beforeAll(async () => {
  database = await startTestDatabase();
  tenantA = database.tenantA;
  tenantB = database.tenantB;
  const admin = database.admin;
  ownerCompany = await insertId(
    admin,
    "insert into company (tenant_id, name, type) values ($1, 'FZAG MTE', 'owner')",
    [tenantA],
  );
  const adminUser = await insertId(
    admin,
    "insert into auth_user (name, email, email_verified) values ('Mandanten-Admin', 'admin@fzag.example', true)",
    [],
  );
  await admin.query(
    "insert into tenant_member (tenant_id, user_id, company_id, display_name, is_admin) values ($1, $2, $3, 'Mandanten-Admin', true)",
    [tenantA, adminUser, ownerCompany],
  );
  projectId = await insertId(
    admin,
    "insert into project (tenant_id, name, start_date, end_date) values ($1, 'Busgate Süd', '2026-01-01', '2027-12-31')",
    [tenantA],
  );

  const settings = readSettings({
    DATABASE_URL: database.appUrl,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
    BETTER_AUTH_URL: AUTH_URL,
    WEB_ORIGIN,
    NODE_ENV: "development",
    DEV_AUTO_LOGIN_EMAIL: "admin@fzag.example",
  });
  app = await NestFactory.create(AppModule.register({ settings, mailer }), {
    logger: false,
    bodyParser: false,
    abortOnError: false,
  });
  configureApp(app);
  configureCors(app, WEB_ORIGIN);
  await app.init();
}, 120_000);

afterAll(async () => {
  await app.close();
  await database.stop();
});

describe("Anmeldung per Magic Link (FA-103, ADR 0003)", () => {
  test("Dev-Anmeldung erstellt eine normale Sitzung für das konfigurierte Konto", async () => {
    const agent = request.agent(app.getHttpServer());
    const signIn = () => agent.post("/dev/auth/sign-in").set("Host", new URL(AUTH_URL).host);
    await signIn().expect(404);
    await signIn().set("Origin", "https://example.org").expect(404);
    await signIn().set("Origin", WEB_ORIGIN).set("X-Forwarded-For", "127.0.0.1").expect(404);
    await signIn().set("Origin", WEB_ORIGIN).set("Host", "example.org").expect(404);
    const response = await signIn().set("Origin", WEB_ORIGIN).expect(200);
    expect(response.body).toEqual({ ok: true });
    expect(response.headers.location).toBeUndefined();
    expect(response.headers["set-cookie"]).toBeDefined();
    expect((await agent.get("/me/tenants")).status).toBe(200);
  });

  test("ohne Anmeldung ist die API gesperrt, /health bleibt offen", async () => {
    const server = app.getHttpServer();
    expect((await request(server).get("/me/tenants")).status).toBe(401);
    expect((await request(server).get("/health")).status).toBe(200);
    const ready = await request(server).get("/ready");
    expect(ready.status).toBe(200);
    expect(ready.body).toEqual({ status: "ok" });
    expect(ready.headers["cache-control"]).toBe("no-store");
  });

  test("#94, FA-101 – fehlendes Blatt und abgeschaltete Mandantentrennung verhindern Bereitschaft", async () => {
    const server = app.getHttpServer();
    for (const [breakSchema, repairSchema] of [
      [
        "ALTER TABLE b5_reference RENAME TO missing_reference",
        "ALTER TABLE missing_reference RENAME TO b5_reference",
      ],
      [
        "ALTER TABLE b5_reference DISABLE ROW LEVEL SECURITY",
        "ALTER TABLE b5_reference ENABLE ROW LEVEL SECURITY",
      ],
      [
        "REVOKE SELECT ON b5_reference FROM infralink_app",
        "GRANT SELECT ON b5_reference TO infralink_app",
      ],
      [
        "ALTER TABLE b5_reference RENAME source TO missing",
        "ALTER TABLE b5_reference RENAME missing TO source",
      ],
    ] as const) {
      await database.admin.query(breakSchema);
      try {
        await request(server).get("/ready").expect(503);
        await request(server).get("/health").expect(200);
      } finally {
        await database.admin.query(repairSchema);
      }
      await request(server).get("/ready").expect(200);
    }
  });

  test("ein eingeladenes Konto meldet sich an und sieht seine Mandanten", async () => {
    const agent = await signIn("admin@fzag.example");
    const tenants = await agent.get("/me/tenants");
    expect(tenants.status).toBe(200);
    expect(tenants.body).toEqual([
      {
        tenantId: tenantA,
        tenantName: "FZAG",
        companyId: ownerCompany,
        companyType: "owner",
        isAdmin: true,
      },
    ]);
  });

  test("ein unbekanntes Konto erhält keinen Link und kein Konto entsteht (nur Eingeladene)", async () => {
    const before = mailer.sent.length;
    const response = await request(app.getHttpServer())
      .post("/api/auth/sign-in/magic-link")
      .set("Origin", WEB_ORIGIN)
      .send({ email: "fremd@example.com", callbackURL: WEB_ORIGIN });
    // Gleiche Antwort wie für eingeladene Konten: keine Auskunft, welche Adressen ein Konto haben.
    expect(response.status).toBe(200);
    const { rows } = await database.admin.query(
      "select 1 from auth_user where email = 'fremd@example.com'",
    );
    expect(rows).toEqual([]);
    expect(mailer.sent.length).toBe(before);
  });

  test("ein Link gilt nur einmal", async () => {
    await signIn("admin@fzag.example");
    const link = mailer.lastLinkTo("admin@fzag.example");
    const second = await request(app.getHttpServer()).get(link);
    expect(second.headers["location"]).toContain("error=");
  });

  test("die Sitzung läuft nach 7 Tagen Inaktivität ab (Kapitel 7.2)", async () => {
    const { rows } = await database.admin.query<{ days: string }>(
      "select round(extract(epoch from (expires_at - created_at)) / 86400) as days from auth_session order by created_at desc limit 1",
    );
    expect(Number(rows[0]?.days)).toBe(7);
  });
});

describe("Mandantenkontext (FA-101)", () => {
  test("ohne Header X-Tenant-Id gibt es keinen Zugriff auf Mandantendaten", async () => {
    const agent = await signIn("admin@fzag.example");
    const response = await agent.get("/companies");
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("TENANT_REQUIRED");
  });

  test("ein fremder Mandant wird abgewiesen, auch wenn seine ID bekannt ist", async () => {
    const agent = await signIn("admin@fzag.example");
    const response = await agent.get("/companies").set("X-Tenant-Id", tenantB);
    expect(response.status).toBe(403);
    expect(response.body.code).toBe("NOT_A_MEMBER");
  });
});

describe("Firmen, Mitarbeitende und Projekte (FA-102, FA-104, FA-105)", () => {
  let plannerCompany: string;
  let otherPlannerCompany: string;
  let plannerAdminId: string;
  let plannerId: string;

  test("Mandanten-Admin legt Firmen an und lädt einen Planer-Admin ein", async () => {
    const agent = await signIn("admin@fzag.example");
    const created = await agent
      .post("/companies")
      .set("X-Tenant-Id", tenantA)
      .set("Origin", WEB_ORIGIN)
      .send({ name: "Ingenieure AG", type: "planner" });
    expect(created.status).toBe(201);
    plannerCompany = created.body.id;
    const other = await agent
      .post("/companies")
      .set("X-Tenant-Id", tenantA)
      .send({ name: "Plan GmbH", type: "planner" });
    otherPlannerCompany = other.body.id;

    const invited = await agent.post("/members").set("X-Tenant-Id", tenantA).send({
      email: "Leitung@Ingenieure.example",
      name: "Planer-Admin",
      companyId: plannerCompany,
      isAdmin: true,
    });
    expect(invited.status).toBe(201);
    expect(invited.body).toMatchObject({
      email: "leitung@ingenieure.example",
      companyType: "planner",
      isAdmin: true,
    });
    plannerAdminId = invited.body.userId;
    expect(mailer.lastLinkTo("leitung@ingenieure.example")).toContain(
      "/api/auth/magic-link/verify",
    );
  });

  test("Planer-Admin verwaltet nur die eigene Firma", async () => {
    const agent = await signIn("leitung@ingenieure.example");
    const invited = await agent
      .post("/members")
      .set("X-Tenant-Id", tenantA)
      .send({ email: "planer@ingenieure.example", name: "Planer", companyId: plannerCompany });
    expect(invited.status).toBe(201);
    plannerId = invited.body.userId;

    const foreign = await agent
      .post("/members")
      .set("X-Tenant-Id", tenantA)
      .send({ email: "x@plan.example", name: "Fremd", companyId: otherPlannerCompany });
    expect(foreign.status).toBe(403);

    const company = await agent
      .post("/companies")
      .set("X-Tenant-Id", tenantA)
      .send({ name: "Neu", type: "planner" });
    expect(company.status).toBe(403);

    const members = await agent.get("/members").set("X-Tenant-Id", tenantA);
    expect(emailsOf(members.body)).toEqual([
      "leitung@ingenieure.example",
      "planer@ingenieure.example",
    ]);
  });

  test("Planer-Admin weist erst zu, wenn er selbst im Projekt bearbeitet", async () => {
    const plannerAdmin = await signIn("leitung@ingenieure.example");
    const tooEarly = await plannerAdmin
      .put(`/projects/${projectId}/members/${plannerId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ access: "edit" });
    expect(tooEarly.status).toBe(403);

    const tenantAdmin = await signIn("admin@fzag.example");
    const assigned = await tenantAdmin
      .put(`/projects/${projectId}/members/${plannerAdminId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ access: "edit" });
    expect(assigned.status).toBe(204);

    const now = await plannerAdmin
      .put(`/projects/${projectId}/members/${plannerId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ access: "edit" });
    expect(now.status).toBe(204);
  });

  test("Bauherr-Mitarbeitende brauchen keine Projektzuweisung", async () => {
    const tenantAdmin = await signIn("admin@fzag.example");
    const tenants = await tenantAdmin.get("/me/tenants");
    const self = tenants.body[0];
    expect(self.companyType).toBe("owner");
    const invited = await tenantAdmin
      .post("/members")
      .set("X-Tenant-Id", tenantA)
      .send({ email: "mte@fzag.example", name: "MTE", companyId: ownerCompany });
    const response = await tenantAdmin
      .put(`/projects/${projectId}/members/${invited.body.userId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ access: "edit" });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe("NOT_NEEDED");
  });

  test("nur der Mandanten-Admin ändert die Mandanteneinstellungen", async () => {
    const plannerAdmin = await signIn("leitung@ingenieure.example");
    const read = await plannerAdmin.get("/tenant").set("X-Tenant-Id", tenantA);
    expect(read.body).toMatchObject({ id: tenantA, name: "FZAG" });
    const denied = await plannerAdmin
      .patch("/tenant")
      .set("X-Tenant-Id", tenantA)
      .send({ name: "Gekapert", version: read.body.version });
    expect(denied.status).toBe(403);
    const tenantAdmin = await signIn("admin@fzag.example");
    const renamed = await tenantAdmin
      .patch("/tenant")
      .set("X-Tenant-Id", tenantA)
      .send({ name: "Flughafen Zürich AG", version: read.body.version });
    expect(renamed.body).toMatchObject({
      name: "Flughafen Zürich AG",
      version: read.body.version + 1,
    });
  });

  test("Planer ohne Admin-Rolle verwaltet niemanden", async () => {
    const planner = await signIn("planer@ingenieure.example");
    const response = await planner
      .patch(`/members/${plannerAdminId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ isAdmin: false, version: 1 });
    expect(response.status).toBe(403);
  });

  test("die eigene Mitgliedschaft lässt sich nicht entfernen (kein Aussperren)", async () => {
    const plannerAdmin = await signIn("leitung@ingenieure.example");
    const response = await plannerAdmin
      .delete(`/members/${plannerAdminId}`)
      .set("X-Tenant-Id", tenantA);
    expect(response.status).toBe(409);
    expect(response.body.code).toBe("SELF");
  });

  test("dasselbe Konto kann bei einem zweiten Mandanten mitarbeiten", async () => {
    const companyB = await insertId(
      database.admin,
      "insert into company (tenant_id, name, type) values ($1, 'Ingenieure AG', 'planner')",
      [tenantB],
    );
    await database.admin.query(
      "insert into tenant_member (tenant_id, user_id, company_id, display_name, is_admin) values ($1, $2, $3, 'Leitung', false)",
      [tenantB, plannerAdminId, companyB],
    );
    const agent = await signIn("leitung@ingenieure.example");
    const tenants = await agent.get("/me/tenants");
    expect(tenantIdsOf(tenants.body)).toEqual([tenantA, tenantB].sort());
    const membersB = await agent.get("/members").set("X-Tenant-Id", tenantB);
    expect(membersB.status).toBe(200);
    expect(emailsOf(membersB.body)).toEqual(["leitung@ingenieure.example"]);
  });

  test("Planer-Admin ernennt keine Admins (geklärt 8.12.2026)", async () => {
    const plannerAdmin = await signIn("leitung@ingenieure.example");
    const invite = await plannerAdmin.post("/members").set("X-Tenant-Id", tenantA).send({
      email: "zweit@ingenieure.example",
      name: "Zweit",
      companyId: plannerCompany,
      isAdmin: true,
    });
    expect(invite.status).toBe(403);
    const promote = await plannerAdmin
      .patch(`/members/${plannerId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ isAdmin: true, version: 1 });
    expect(promote.status).toBe(403);
  });

  test("Mandanten-Admin vergibt Admin-Rollen mit optimistischer Sperre (FA-708)", async () => {
    const tenantAdmin = await signIn("admin@fzag.example");
    const promote = await tenantAdmin
      .patch(`/members/${plannerId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ isAdmin: true, version: 1 });
    expect(promote.status).toBe(204);
    const stale = await tenantAdmin
      .patch(`/members/${plannerId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ isAdmin: false, version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("VERSION_CONFLICT");
    const demote = await tenantAdmin
      .patch(`/members/${plannerId}`)
      .set("X-Tenant-Id", tenantA)
      .send({ isAdmin: false, version: 2 });
    expect(demote.status).toBe(204);
  });

  test("nach dem Entfernen ist der Zugriff sofort weg, die Projektzuweisung ebenso", async () => {
    const planner = await signIn("planer@ingenieure.example");
    expect((await planner.get("/companies").set("X-Tenant-Id", tenantA)).status).toBe(200);
    const plannerAdmin = await signIn("leitung@ingenieure.example");
    const removed = await plannerAdmin.delete(`/members/${plannerId}`).set("X-Tenant-Id", tenantA);
    expect(removed.status).toBe(204);
    const after = await planner.get("/companies").set("X-Tenant-Id", tenantA);
    expect(after.status).toBe(403);
    const { rows } = await database.admin.query("select 1 from project_member where user_id = $1", [
      plannerId,
    ]);
    expect(rows).toEqual([]);
  });

  test("ein fremder Mandant erfährt weder Namen noch Existenz eines Kontos (FA-101)", async () => {
    const companyB = await insertId(
      database.admin,
      "insert into company (tenant_id, name, type) values ($1, 'Bauherr B', 'owner')",
      [tenantB],
    );
    const adminB = await insertId(
      database.admin,
      "insert into auth_user (name, email, email_verified) values ('Admin B', 'admin@b.example', true)",
      [],
    );
    await database.admin.query(
      "insert into tenant_member (tenant_id, user_id, company_id, display_name, is_admin) values ($1, $2, $3, 'Admin B', true)",
      [tenantB, adminB, companyB],
    );
    const agent = await signIn("admin@b.example");
    const invited = await agent
      .post("/members")
      .set("X-Tenant-Id", tenantB)
      .send({ email: "ADMIN@fzag.example", name: "Irgendwer", companyId: companyB });
    expect(invited.status).toBe(201);
    expect(invited.body.name).toBe("Irgendwer");
    const fresh = await agent
      .post("/members")
      .set("X-Tenant-Id", tenantB)
      .send({ email: "neu@b.example", name: "Neu", companyId: companyB });
    expect(Object.keys(fresh.body).sort()).toEqual(Object.keys(invited.body).sort());

    const tenantAdmin = await signIn("admin@fzag.example");
    const membersA = await tenantAdmin.get("/members").set("X-Tenant-Id", tenantA);
    const self = z
      .array(memberSchema)
      .parse(membersA.body)
      .find((member) => member.email === "admin@fzag.example");
    expect(self?.name).toBe("Mandanten-Admin");
  });

  test("über Mandantengrenzen gibt es weder Firmen noch Projekte (404)", async () => {
    const agent = await signIn("admin@b.example");
    const foreignCompany = await agent
      .post("/members")
      .set("X-Tenant-Id", tenantB)
      .send({ email: "x@b.example", name: "X", companyId: plannerCompany });
    expect(foreignCompany.status).toBe(404);
    const members = z
      .array(memberSchema)
      .parse((await agent.get("/members").set("X-Tenant-Id", tenantB)).body);
    const someone = members.find((member) => member.email === "neu@b.example");
    const foreignProject = await agent
      .put(`/projects/${projectId}/members/${someone?.userId ?? ""}`)
      .set("X-Tenant-Id", tenantB)
      .send({ access: "edit" });
    expect(foreignProject.status).toBe(404);
  });

  test("Anmeldelink lässt sich erneut senden, Adresse unabhängig von Gross/Klein", async () => {
    const before = mailer.sent.length;
    const tenantAdmin = await signIn("admin@fzag.example");
    const resend = await tenantAdmin
      .post(`/members/${plannerAdminId}/sign-in-link`)
      .set("X-Tenant-Id", tenantA);
    expect(resend.status).toBe(204);
    await sleep(50);
    expect(mailer.sent.length).toBeGreaterThan(before);
    const upper = await request(app.getHttpServer())
      .post("/api/auth/sign-in/magic-link")
      .set("Origin", WEB_ORIGIN)
      .send({ email: "LEITUNG@INGENIEURE.EXAMPLE", callbackURL: WEB_ORIGIN });
    expect(upper.status).toBe(200);
  });

  test("der Browser darf PATCH von der Web-App aus senden (CORS)", async () => {
    const preflight = await request(app.getHttpServer())
      .options("/tenant")
      .set("Origin", WEB_ORIGIN)
      .set("Access-Control-Request-Method", "PATCH")
      .set("Access-Control-Request-Headers", "content-type,x-tenant-id");
    expect(preflight.headers["access-control-allow-methods"]).toContain("PATCH");
    expect(preflight.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
    expect(preflight.headers["access-control-allow-credentials"]).toBe("true");
  });

  test("jede Änderung steht im Audit-Log mit dem handelnden Konto (FA-704)", async () => {
    const { rows } = await database.admin.query<{ entity: string; actor: boolean }>(
      "select entity, actor_id is not null as actor from audit_log where tenant_id = $1 and entity in ('company', 'tenant_member', 'project_member')",
      [tenantA],
    );
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.every((row) => row.actor)).toBe(true);
  });
});

describe("Anmeldung per Entra ID (FA-103)", () => {
  test("leitet zum Entra-Mandanten des Bauherrn weiter, nie zu «common»", async () => {
    const settings = readSettings({
      DATABASE_URL: database.appUrl,
      BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-1234",
      BETTER_AUTH_URL: AUTH_URL,
      WEB_ORIGIN,
      MICROSOFT_CLIENT_ID: "client-id",
      MICROSOFT_CLIENT_SECRET: "client-secret",
      MICROSOFT_TENANT_ID: "11111111-2222-3333-4444-555555555555",
    });
    const sso = await NestFactory.create(AppModule.register({ settings, mailer }), {
      logger: false,
      bodyParser: false,
      abortOnError: false,
    });
    configureApp(sso);
    await sso.init();
    try {
      const response = await request(sso.getHttpServer())
        .post("/api/auth/sign-in/social")
        .set("Origin", WEB_ORIGIN)
        .send({ provider: "microsoft", callbackURL: WEB_ORIGIN });
      expect(response.status).toBe(200);
      const target = new URL(response.body.url);
      expect(target.host).toBe("login.microsoftonline.com");
      expect(target.pathname).toContain("11111111-2222-3333-4444-555555555555");
      expect(target.searchParams.get("redirect_uri")).toBe(
        `${AUTH_URL}/api/auth/callback/microsoft`,
      );
    } finally {
      await sso.close();
    }
  });
});
