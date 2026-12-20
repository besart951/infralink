import { z } from "zod";

/** Entra-Mandanten, die jedes Microsoft-Konto zulassen; damit wäre die Verknüpfung per E-Mail unsicher (ADR 0003). */
const OPEN_ENTRA_TENANTS = new Set(["common", "organizations", "consumers"]);

const optional = z
  .string()
  .trim()
  .transform((value) => (value === "" ? undefined : value))
  .optional();

const environmentSchema = z.object({
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET braucht mindestens 32 Zeichen"),
  BETTER_AUTH_URL: z.url(),
  WEB_ORIGIN: z.url(),
  MICROSOFT_CLIENT_ID: optional,
  MICROSOFT_CLIENT_SECRET: optional,
  MICROSOFT_TENANT_ID: optional,
  MICROSOFT_ALLOWED_DOMAINS: z.string().trim().default("zrh.ch"),
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  SMTP_FROM: z.string().trim().min(3).default("InfraLink <noreply@infralink.ch>"),
  NODE_ENV: optional,
  DEV_AUTO_LOGIN_EMAIL: z
    .string()
    .trim()
    .transform((value) => (value === "" ? undefined : value.toLowerCase()))
    .pipe(z.email().optional())
    .optional(),
});

export type MicrosoftSettings = {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly tenantId: string;
  /** Nur Adressen dieser Domains dürfen sich per Entra ID anmelden (ADR 0003). */
  readonly allowedDomains: ReadonlyArray<string>;
};

export type SmtpSettings = {
  readonly host: string;
  readonly port: number;
  readonly user: string | undefined;
  readonly password: string | undefined;
};

/** Einstellungen aus der Umgebung, beim Start einmal geprüft. Zugangsdaten nur über Umgebungsvariablen. */
export class AppSettings {
  constructor(
    readonly databaseUrl: string,
    readonly authSecret: string,
    readonly authUrl: string,
    readonly webOrigin: string,
    readonly microsoft: MicrosoftSettings | undefined,
    readonly smtp: SmtpSettings | undefined,
    readonly mailFrom: string,
    readonly developmentLoginEmail: string | undefined,
  ) {}
}

function microsoftOf(env: z.infer<typeof environmentSchema>): MicrosoftSettings | undefined {
  const {
    MICROSOFT_CLIENT_ID: clientId,
    MICROSOFT_CLIENT_SECRET: clientSecret,
    MICROSOFT_TENANT_ID: tenantId,
  } = env;
  if (clientId === undefined && clientSecret === undefined && tenantId === undefined) {
    return undefined;
  }
  if (clientId === undefined || clientSecret === undefined || tenantId === undefined) {
    throw new Error(
      "Entra ID braucht MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET und MICROSOFT_TENANT_ID",
    );
  }
  if (OPEN_ENTRA_TENANTS.has(tenantId.toLowerCase())) {
    throw new Error(
      "MICROSOFT_TENANT_ID muss der Entra-Mandant des Bauherrn sein, nicht «common» (ADR 0003)",
    );
  }
  // Entra liefert den Mandanten im Issuer als GUID; ein Domainname liesse jede Anmeldung scheitern.
  if (!z.guid().safeParse(tenantId).success) {
    throw new Error("MICROSOFT_TENANT_ID muss die GUID des Entra-Mandanten sein");
  }
  const allowedDomains = env.MICROSOFT_ALLOWED_DOMAINS.split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter((domain) => domain !== "");
  if (allowedDomains.length === 0) {
    throw new Error("MICROSOFT_ALLOWED_DOMAINS braucht mindestens eine Domain");
  }
  return { clientId, clientSecret, tenantId, allowedDomains };
}

/** Liest und prüft die Umgebung; ungültige Werte brechen den Start mit klarer Meldung ab. */
export function readSettings(
  environment: Readonly<Record<string, string | undefined>>,
): AppSettings {
  const parsed = environmentSchema.safeParse(environment);
  if (!parsed.success) {
    throw new Error(`Ungültige Umgebung: ${z.prettifyError(parsed.error)}`);
  }
  const env = parsed.data;
  // Ohne SMTP landen Anmeldelinks im Log; in Produktion wäre das ein Zugang für alle, die Logs lesen (Review #91).
  if (env.NODE_ENV === "production") {
    if (env.SMTP_HOST === undefined) {
      throw new Error("SMTP_HOST fehlt. In Produktion gehen Anmeldelinks nur per Mail.");
    }
    for (const address of [env.WEB_ORIGIN, env.BETTER_AUTH_URL]) {
      const url = new URL(address);
      if (url.protocol !== "https:" || url.origin !== address) {
        throw new Error(
          "WEB_ORIGIN und BETTER_AUTH_URL müssen HTTPS-Adressen ohne Pfad, Anmeldedaten oder Parameter sein.",
        );
      }
    }
  }
  const smtp =
    env.SMTP_HOST === undefined
      ? undefined
      : {
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          user: env.SMTP_USER,
          password: env.SMTP_PASSWORD,
        };
  return new AppSettings(
    env.DATABASE_URL,
    env.BETTER_AUTH_SECRET,
    env.BETTER_AUTH_URL,
    env.WEB_ORIGIN,
    microsoftOf(env),
    smtp,
    env.SMTP_FROM,
    env.NODE_ENV === "development" &&
      [env.BETTER_AUTH_URL, env.WEB_ORIGIN].every((address) => {
        const url = new URL(address);
        return (
          ["http:", "https:"].includes(url.protocol) &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        );
      })
      ? env.DEV_AUTO_LOGIN_EMAIL
      : undefined,
  );
}
