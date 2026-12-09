import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { createTenant } from "../../src/db/bootstrap.ts";
import type { TestDatabase } from "./database.fixture.ts";
import { startTestDatabase } from "./database.fixture.ts";

/** Erster Mandant im Betrieb (ADR 0003, README «Produktion»). */
let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await database.stop();
});

describe("Mandant mit erstem Mandanten-Admin anlegen", () => {
  test("legt Mandant, Bauherrenfirma und Admin an; zweimal derselbe Name ist ein Fehler", async () => {
    const input = {
      tenant: "Flughafen Zürich AG",
      company: "FZAG MTE",
      email: "Anna.Muster@zrh.example",
      name: "Anna Muster",
    };
    const created = await createTenant(database.admin, input);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const member = await database.admin.query<{
      email: string;
      is_admin: boolean;
      type: string;
      company: string;
    }>(
      `select u.email, m.is_admin, c.type, c.name as company from tenant_member m
         join auth_user u on u.id = m.user_id join company c on c.id = m.company_id
        where m.tenant_id = $1`,
      [created.value.tenantId],
    );
    expect(member.rows).toEqual([
      { email: "anna.muster@zrh.example", is_admin: true, type: "owner", company: "FZAG MTE" },
    ]);
    expect(await createTenant(database.admin, input)).toEqual({
      ok: false,
      error: { code: "TENANT_EXISTS" },
    });
  });

  test("vorhandenes Konto wird für einen zweiten Mandanten wiederverwendet", async () => {
    const created = await createTenant(database.admin, {
      tenant: "Zweiter Bauherr",
      company: "Bauherr B",
      email: "anna.muster@zrh.example",
      name: "Anna Muster",
    });
    expect(created.ok).toBe(true);
    const users = await database.admin.query<{ count: string }>(
      "select count(*) from auth_user where email = 'anna.muster@zrh.example'",
    );
    expect(users.rows[0]?.count).toBe("1");
  });

  test("ungültige E-Mail oder leere Angaben legen nichts an", async () => {
    expect(
      await createTenant(database.admin, {
        tenant: "Dritter",
        company: "C",
        email: "kein-mail",
        name: "X",
      }),
    ).toEqual({ ok: false, error: { code: "INVALID", field: "email" } });
    expect(
      await createTenant(database.admin, { tenant: " ", company: "C", email: "a@b.ch", name: "X" }),
    ).toEqual({ ok: false, error: { code: "INVALID", field: "tenant" } });
  });
});
