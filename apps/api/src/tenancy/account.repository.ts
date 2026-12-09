import { eq, sql } from "drizzle-orm";
import type { Database } from "../db/database.ts";
import { authUsers } from "../db/schema/index.ts";

/** Konto einer Person, mandantenübergreifend (ADR 0003). */
export type Account = { readonly id: string; readonly email: string; readonly name: string };

export type TenantMembership = {
  readonly tenantId: string;
  readonly tenantName: string;
  readonly companyId: string;
  readonly companyType: string;
  readonly isAdmin: boolean;
};

/** Konten und Mitgliedschaften über Mandanten hinweg; nur mit der Benutzer-ID aus einer geprüften Sitzung. */
export type AccountProfile = {
  readonly name: string;
  readonly email: string;
  readonly code: string | null;
};

export class AccountRepository {
  /** Mandanten eines Kontos über die Funktion `user_tenants` (Migration 0003). */
  async tenantsOf(db: Database, userId: string): Promise<ReadonlyArray<TenantMembership>> {
    const result = await db.execute<{
      tenant_id: string;
      tenant_name: string;
      company_id: string;
      company_type: string;
      is_admin: boolean;
    }>(sql`select * from user_tenants(${userId}::uuid)`);
    return result.rows.map((row) => ({
      tenantId: row.tenant_id,
      tenantName: row.tenant_name,
      companyId: row.company_id,
      companyType: row.company_type,
      isAdmin: row.is_admin,
    }));
  }

  /** Eigenes Konto: Name, E-Mail und Kürzel (FA-106). */
  async profile(db: Database, userId: string): Promise<AccountProfile | undefined> {
    const [row] = await db
      .select({ name: authUsers.name, email: authUsers.email, code: authUsers.code })
      .from(authUsers)
      .where(eq(authUsers.id, userId));
    return row;
  }

  /** Kürzel setzen; leer heisst: Teil der E-Mail vor dem @ (FA-106). */
  async setCode(db: Database, userId: string, code: string | null): Promise<void> {
    await db
      .update(authUsers)
      .set({ code, updatedAt: sql`now()` })
      .where(eq(authUsers.id, userId));
  }

  /** Gibt es ein (eingeladenes) Konto zu dieser Adresse? */
  async exists(db: Database, email: string): Promise<boolean> {
    const [row] = await db
      .select({ id: authUsers.id })
      .from(authUsers)
      .where(eq(authUsers.email, email.trim().toLowerCase()));
    return row !== undefined;
  }

  async emailOf(db: Database, userId: string): Promise<string | undefined> {
    const [row] = await db
      .select({ email: authUsers.email })
      .from(authUsers)
      .where(eq(authUsers.id, userId));
    return row?.email;
  }

  /** Bestehendes Konto zur E-Mail-Adresse oder ein neues, noch nicht bestätigtes Konto (Einladung). */
  async findOrCreate(db: Database, email: string, name: string): Promise<Account> {
    const normalized = email.trim().toLowerCase();
    const [created] = await db
      .insert(authUsers)
      .values({ email: normalized, name, emailVerified: false })
      .onConflictDoNothing({ target: authUsers.email })
      .returning({ id: authUsers.id, email: authUsers.email, name: authUsers.name });
    if (created !== undefined) {
      return created;
    }
    const [existing] = await db
      .select({ id: authUsers.id, email: authUsers.email, name: authUsers.name })
      .from(authUsers)
      .where(eq(authUsers.email, normalized));
    if (existing === undefined) {
      throw new Error("Konto weder angelegt noch gefunden");
    }
    return existing;
  }
}
