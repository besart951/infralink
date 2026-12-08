import { describe, expect, test } from "vite-plus/test";
import { entraDomainAllowed } from "../../src/auth/create-auth.ts";

describe("Entra ID verknüpft nur Adressen der Domains des Bauherrn (ADR 0003)", () => {
  const domains = ["zrh.ch"];

  test("Konten der FZAG-Domain, auch mit Grossbuchstaben", () => {
    expect(entraDomainAllowed("anna.muster@zrh.ch", domains)).toBe(true);
    expect(entraDomainAllowed("Anna.Muster@ZRH.CH", domains)).toBe(true);
  });

  test("externe Planer bleiben beim Magic Link, auch wenn Entra ihre Adresse meldet", () => {
    expect(entraDomainAllowed("leitung@ingenieure.example", domains)).toBe(false);
    expect(entraDomainAllowed("x@zrh.ch.example", domains)).toBe(false);
    expect(entraDomainAllowed("x@sub.zrh.ch", domains)).toBe(false);
  });

  test("ohne Adresse keine Verknüpfung", () => {
    expect(entraDomainAllowed(undefined, domains)).toBe(false);
    expect(entraDomainAllowed("@zrh.ch", domains)).toBe(false);
  });
});
