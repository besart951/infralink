import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import type { AppSettings } from "../config/app-settings.ts";
import type { Database } from "../db/database.ts";
import { authAccounts, authSessions, authUsers, authVerifications } from "../db/schema/index.ts";
import type { Mailer } from "../mail/mailer.ts";

const DAY = 60 * 60 * 24;
const MAGIC_LINK_LIFETIME = 15 * 60;

const AUTH_BASE_PATH = "/api/auth";

/**
 * Better Auth nach ADR 0001 und ADR 0003: nur eingeladene Konten, Magic Link per E-Mail, Entra ID nur für den
 * Entra-Mandanten des Bauherrn, Sitzung gleitend 7 Tage. Rollen führt InfraLink selbst.
 */
export function createAuth(db: Database, settings: AppSettings, mailer: Mailer) {
  const microsoft = settings.microsoft;
  return betterAuth({
    appName: "InfraLink",
    baseURL: settings.authUrl,
    basePath: AUTH_BASE_PATH,
    secret: settings.authSecret,
    trustedOrigins: [settings.webOrigin],
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: authUsers,
        session: authSessions,
        account: authAccounts,
        verification: authVerifications,
      },
    }),
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: { enabled: false },
    session: { expiresIn: 7 * DAY, updateAge: DAY },
    account: { accountLinking: { enabled: true, trustedProviders: ["microsoft"] } },
    socialProviders:
      microsoft === undefined
        ? {}
        : {
            microsoft: {
              clientId: microsoft.clientId,
              clientSecret: microsoft.clientSecret,
              tenantId: microsoft.tenantId,
              prompt: "select_account",
              disableSignUp: true,
            },
          },
    plugins: [
      magicLink({
        disableSignUp: true,
        expiresIn: MAGIC_LINK_LIFETIME,
        storeToken: "hashed",
        sendMagicLink: async ({ email, url }) => {
          // Nur eingeladene Konten erhalten Post. Die Antwort an den Client bleibt gleich, damit sich
          // nicht ablesen lässt, welche Adressen ein Konto haben.
          const [account] = await db
            .select({ id: authUsers.id })
            .from(authUsers)
            .where(eq(authUsers.email, email.trim().toLowerCase()));
          if (account === undefined) {
            return;
          }
          await mailer.send({
            to: email,
            subject: "Ihr Anmeldelink für InfraLink",
            text: [
              "Guten Tag",
              "",
              "Mit diesem Link melden Sie sich bei InfraLink an. Er gilt 15 Minuten und nur einmal:",
              url,
              "",
              "Haben Sie keinen Link angefordert, können Sie diese E-Mail ignorieren.",
            ].join("\n"),
          });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
