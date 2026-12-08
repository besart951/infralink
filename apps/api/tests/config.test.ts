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

  test("Entra ID verlangt alle drei Werte", () => {
    expect(() => readSettings({ ...base, MICROSOFT_CLIENT_ID: "id" })).toThrow(
      /MICROSOFT_TENANT_ID/,
    );
  });

  test("ein zu kurzes Secret bricht den Start ab", () => {
    expect(() => readSettings({ ...base, BETTER_AUTH_SECRET: "kurz" })).toThrow(/32 Zeichen/);
  });
});
