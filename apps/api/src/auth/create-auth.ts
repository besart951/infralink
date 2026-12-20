import { errorCategory } from "../error-category.ts";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import { Logger } from "@nestjs/common";
import type { AppSettings } from "../config/app-settings.ts";
import type { Database } from "../db/database.ts";
import { authAccounts, authSessions, authUsers, authVerifications } from "../db/schema/index.ts";
import type { AccountRepository } from "../tenancy/account.repository.ts";
import type { Mailer } from "../mail/mailer.ts";
import { DevelopmentSignInLinkStore } from "./development-sign-in-link-store.ts";

const DAY = 60 * 60 * 24;
const MAGIC_LINK_LIFETIME = 15 * 60;

const AUTH_BASE_PATH = "/api/auth";

/**
 * Better Auth nach ADR 0001 und ADR 0003: nur eingeladene Konten, Magic Link per E-Mail, Entra ID nur für den
 * Entra-Mandanten des Bauherrn, Sitzung gleitend 7 Tage. Rollen führt InfraLink selbst.
 */
/** Entra ID darf ein Konto nur verknüpfen, wenn dessen Adresse zu einer Domain des Bauherrn gehört (ADR 0003). */
export function entraDomainAllowed(
  email: string | undefined,
  allowedDomains: ReadonlyArray<string>,
): boolean {
  const at = email?.lastIndexOf("@") ?? -1;
  if (email === undefined || at < 1) {
    return false;
  }
  return allowedDomains.includes(email.slice(at + 1).toLowerCase());
}

export function createAuth(
  db: Database,
  settings: AppSettings,
  mailer: Mailer,
  accounts: AccountRepository,
  developmentSignInLinks: DevelopmentSignInLinkStore,
) {
  const microsoft = settings.microsoft;
  const logger = new Logger("Auth");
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
    account: {
      // Eingeladene Konten sind noch unbestätigt; Entra ID darf sie trotzdem verknüpfen, aber nur für
      // Adressen der Domains des Bauherrn (Hook unten, ADR 0003).
      accountLinking: {
        enabled: true,
        trustedProviders: ["microsoft"],
        requireLocalEmailVerified: false,
      },
    },
    databaseHooks: {
      account: {
        create: {
          before: async (account) => {
            if (account.providerId !== "microsoft") {
              return;
            }
            const email = await accounts.emailOf(db, account.userId);
            if (!entraDomainAllowed(email, microsoft?.allowedDomains ?? [])) {
              logger.warn(
                "Entra-Verknüpfung abgelehnt: Adresse ausserhalb der Domains des Bauherrn",
              );
              return false;
            }
          },
        },
      },
    },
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
          // Nur eingeladene Konten erhalten Post. Antwort und Antwortzeit bleiben gleich: der Versand läuft im
          // Hintergrund, damit sich nicht ablesen lässt, welche Adressen ein Konto haben.
          if (!(await accounts.exists(db, email))) {
            return;
          }
          if (developmentSignInLinks.capture(email, url)) {
            return;
          }
          void mailer
            .send({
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
            })
            .catch((error: unknown) => {
              logger.error(`Anmeldelink nicht versandt: ${errorCategory(error)}`);
            });
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
