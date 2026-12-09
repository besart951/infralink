import type { Result } from "@infralink/domain";
import { FZAG_NAMING_SCHEME, err, ok } from "@infralink/domain";
import type pg from "pg";

export type NewTenant = {
  /** Name des Mandanten, z. B. «Flughafen Zürich AG». */
  readonly tenant: string;
  /** Firma des Bauherrn im Mandanten, z. B. «FZAG MTE». */
  readonly company: string;
  /** Erste Person mit Rolle Mandanten-Admin; meldet sich per Magic Link oder Entra ID an (ADR 0003). */
  readonly email: string;
  readonly name: string;
};

export type NewTenantError =
  | { readonly code: "TENANT_EXISTS" }
  | { readonly code: "INVALID"; readonly field: keyof NewTenant };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Ersten Mandanten im Betrieb anlegen (Pflichtenheft 2.1, ADR 0003): Mandant, Bauherrenfirma und die erste
 * Person als Mandanten-Admin. Alles Weitere (Firmen, Einladungen) macht dieser Admin in der Anwendung. Läuft mit
 * der Eigentümerrolle in einer Transaktion; ein Mandant mit demselben Namen wird nicht doppelt angelegt, auch nicht
 * bei zwei gleichzeitigen Aufrufen (Advisory Lock). Namensschema ist das der FZAG, des ersten Mandanten.
 * Kein Live-Ereignis in der Outbox: beim Einrichten ist niemand angemeldet, der es empfangen könnte.
 */
export async function createTenant(
  pool: pg.Pool,
  input: NewTenant,
): Promise<Result<{ readonly tenantId: string; readonly userId: string }, NewTenantError>> {
  const values = {
    tenant: input.tenant.trim(),
    company: input.company.trim(),
    email: input.email.trim().toLowerCase(),
    name: input.name.trim(),
  };
  for (const field of ["tenant", "company", "name"] as const) {
    if (values[field] === "") {
      return err({ code: "INVALID", field });
    }
  }
  if (!EMAIL.test(values.email)) {
    return err({ code: "INVALID", field: "email" });
  }
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock(hashtext('infralink.create_tenant'))");
    const existing = await client.query("select 1 from tenant where lower(name) = lower($1)", [
      values.tenant,
    ]);
    if ((existing.rowCount ?? 0) > 0) {
      await client.query("rollback");
      return err({ code: "TENANT_EXISTS" });
    }
    const tenant = await client.query<{ id: string }>(
      "insert into tenant (name, naming_scheme) values ($1, $2) returning id",
      [values.tenant, JSON.stringify(FZAG_NAMING_SCHEME)],
    );
    const tenantId = tenant.rows[0]?.id ?? "";
    const company = await client.query<{ id: string }>(
      "insert into company (tenant_id, name, type) values ($1, $2, 'owner') returning id",
      [tenantId, values.company],
    );
    // Ein Konto gilt mandantenübergreifend (ADR 0003): vorhandenes Konto mit dieser Adresse wiederverwenden.
    const user = await client.query<{ id: string }>(
      `with found as (select id from auth_user where lower(email) = $1),
            created as (
              insert into auth_user (name, email, email_verified)
              select $2, $1, false where not exists (select 1 from found)
              returning id
            )
       select id from found union all select id from created`,
      [values.email, values.name],
    );
    const userId = user.rows[0]?.id ?? "";
    await client.query(
      "insert into tenant_member (tenant_id, user_id, company_id, display_name, is_admin) values ($1, $2, $3, $4, true)",
      [tenantId, userId, company.rows[0]?.id, values.name],
    );
    await client.query("commit");
    return ok({ tenantId, userId });
  } catch (error: unknown) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
