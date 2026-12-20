import { describe, expect, test } from "vite-plus/test";
import { readSettings } from "../src/config/app-settings.ts";

const base = {
  DATABASE_URL: "postgres://app@127.0.0.1:5432/infralink",
  BETTER_AUTH_SECRET: "x".repeat(32),
  BETTER_AUTH_URL: "https://api.infralink.example",
  WEB_ORIGIN: "https://infralink.example",
};

describe("Einstellungen aus der Umgebung (ADR 0003)", () => {
  test("ohne Entra ID und SMTP startet die App mit Magic Link im Log", () => {
    const settings = readSettings(base);
    expect(settings.microsoft).toBeUndefined();
    expect(settings.smtp).toBeUndefined();
  });

  test("in Produktion ohne SMTP kein Start, damit keine Anmeldelinks im Log stehen", () => {
    expect(() => readSettings({ ...base, NODE_ENV: "production" })).toThrow(/SMTP_HOST fehlt/);
    expect(() => readSettings({ ...base, NODE_ENV: "production", MAIL_LOG: "1" })).toThrow(
      /SMTP_HOST fehlt/,
    );
    expect(
      readSettings({
        ...base,
        NODE_ENV: "production",
        SMTP_HOST: "mail.example.ch",
        DEV_AUTO_LOGIN_EMAIL: "admin@example.ch",
      }).developmentLoginEmail,
    ).toBeUndefined();
    expect(
      readSettings({ ...base, NODE_ENV: "production", SMTP_HOST: "mail.example.ch" }).smtp,
    ).toMatchObject({
      host: "mail.example.ch",
    });
  });

  test.each(["WEB_ORIGIN", "BETTER_AUTH_URL"])(
    "FA-103, #96: Produktion verlangt HTTPS und reine Origins für %s",
    (key) => {
      for (const address of [
        "http://example.ch",
        "https://name@example.ch",
        "https://example.ch/pfad",
        "https://example.ch/?debug",
        "https://example.ch/#debug",
      ]) {
        expect(() =>
          readSettings({
            ...base,
            NODE_ENV: "production",
            SMTP_HOST: "smtp.example.ch",
            [key]: address,
          }),
        ).toThrow(/HTTPS/);
      }
    },
  );

  test("Dev-Anmeldung ist nur in Entwicklung aktiv und normalisiert die E-Mail", () => {
    expect(
      readSettings({
        ...base,
        WEB_ORIGIN: "http://localhost:5173",
        BETTER_AUTH_URL: "http://localhost:3000",
        NODE_ENV: "development",
        DEV_AUTO_LOGIN_EMAIL: " Admin@Example.ch ",
      }).developmentLoginEmail,
    ).toBe("admin@example.ch");
    expect(
      readSettings({ ...base, NODE_ENV: "development", DEV_AUTO_LOGIN_EMAIL: "admin@example.ch" })
        .developmentLoginEmail,
    ).toBeUndefined();
    expect(readSettings(base).developmentLoginEmail).toBeUndefined();
  });

  test("Entra ID nur mit einem festen Entra-Mandanten, nie «common»", () => {
    expect(() =>
      readSettings({
        ...base,
        MICROSOFT_CLIENT_ID: "id",
        MICROSOFT_CLIENT_SECRET: "secret",
        MICROSOFT_TENANT_ID: "common",
      }),
    ).toThrow(/common/);
  });

  test("Entra-Mandant als GUID, Domains mit Standard zrh.ch", () => {
    const entra = { ...base, MICROSOFT_CLIENT_ID: "id", MICROSOFT_CLIENT_SECRET: "secret" };
    expect(() => readSettings({ ...entra, MICROSOFT_TENANT_ID: "zrh.onmicrosoft.com" })).toThrow(
      /GUID/,
    );
    const settings = readSettings({
      ...entra,
      MICROSOFT_TENANT_ID: "11111111-2222-3333-4444-555555555555",
    });
    expect(settings.microsoft?.allowedDomains).toEqual(["zrh.ch"]);
    const custom = readSettings({
      ...entra,
      MICROSOFT_TENANT_ID: "11111111-2222-3333-4444-555555555555",
      MICROSOFT_ALLOWED_DOMAINS: "zrh.ch, Flughafen-Zuerich.ch",
    });
    expect(custom.microsoft?.allowedDomains).toEqual(["zrh.ch", "flughafen-zuerich.ch"]);
  });

  test("Entra ID verlangt alle drei Werte", () => {
    expect(() => readSettings({ ...base, MICROSOFT_CLIENT_ID: "id" })).toThrow(
      /MICROSOFT_TENANT_ID/,
    );
  });

  test("ein zu kurzes Secret bricht den Start ab", () => {
    expect(() => readSettings({ ...base, BETTER_AUTH_SECRET: "kurz" })).toThrow(/32 Zeichen/);
  });
});
