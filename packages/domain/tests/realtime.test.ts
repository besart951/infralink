import { describe, expect, test } from "vite-plus/test";
import type { Member, Viewer } from "../src/index.ts";
import { canSeeEvent, visibilityOf } from "../src/index.ts";

function viewer(member: Partial<Member>, cabinets: ReadonlyArray<string> = []): Viewer {
  return {
    member: { userId: "u", companyId: "c", companyType: "planner", isAdmin: false, ...member },
    cabinetIds: new Set(cabinets),
    buildingGroupIds: new Set(cabinets.length > 0 ? ["g228"] : []),
    projectIds: new Set(cabinets.length > 0 ? ["p1"] : []),
  };
}

describe("Live-Ereignisse nur an Berechtigte (T-14, Pflichtenheft 7.4)", () => {
  test("FA-825 · T-14 · GMS-Läufe nur für Bauherr/MTE, auch ohne Adminrecht", () => {
    const event = visibilityOf("owner", null);
    expect(event).toEqual({ kind: "owner" });
    for (const isAdmin of [false, true]) {
      expect(canSeeEvent(viewer({ companyType: "owner", isAdmin }), event)).toBe(true);
      for (const companyType of ["planner", "contractor"] as const) {
        expect(canSeeEvent(viewer({ companyType, isAdmin }, ["k1111"]), event)).toBe(false);
      }
    }
  });
  test("Planer B mit Projekt sieht Gruppe 228 und Controller BAA, C ohne Projekt nichts davon", () => {
    const b = viewer({}, ["k1111"]);
    const c = viewer({});
    const group = { kind: "building-group", id: "g228" } as const;
    const cabinet = { kind: "cabinet", id: "k1111" } as const;
    expect([canSeeEvent(b, group), canSeeEvent(b, cabinet)]).toEqual([true, true]);
    expect([canSeeEvent(c, group), canSeeEvent(c, cabinet)]).toEqual([false, false]);
    expect(canSeeEvent(c, { kind: "tenant" })).toBe(true);
    expect(canSeeEvent(c, { kind: "project", id: "p1" })).toBe(false);
  });

  test("Bauherr sieht die ganze Struktur, Mitgliederänderungen nur Admins", () => {
    const owner = viewer({ companyType: "owner" });
    expect(canSeeEvent(owner, { kind: "cabinet", id: "k9" })).toBe(true);
    expect(canSeeEvent(owner, { kind: "admins" })).toBe(false);
    expect(canSeeEvent(viewer({ companyType: "owner", isAdmin: true }), { kind: "admins" })).toBe(
      true,
    );
    // Admin einer Planerfirma ist kein Mandanten-Admin (ADR 0003).
    expect(canSeeEvent(viewer({ isAdmin: true }), { kind: "admins" })).toBe(false);
  });

  test("gespeicherte Sichtbarkeit: unbekannt oder ohne ID nur für Admins", () => {
    expect(visibilityOf("cabinet", "k1")).toEqual({ kind: "cabinet", id: "k1" });
    expect(visibilityOf("cabinet", null)).toEqual({ kind: "admins" });
    expect(visibilityOf("irgendwas", "x")).toEqual({ kind: "admins" });
    expect(visibilityOf("tenant", null)).toEqual({ kind: "tenant" });
  });
});

test("FA-820 T-27 · Firmeninterne Ereignisse bleiben bei der Firma. Bauherr erhält erst die Freigabe.", () => {
  const planner = { ...viewer({}, ["k"]), costProjectIds: new Set(["p"]) };
  const owner = viewer({ companyType: "owner", isAdmin: true });
  const other = { ...planner, member: { ...planner.member, companyId: "other" } };
  const internal = visibilityOf("cost", "c", "p");
  const released = visibilityOf("offer", "c", "p");
  const prices = visibilityOf("price-book", "c", null);
  for (const event of [internal, prices]) {
    expect(canSeeEvent(planner, event)).toBe(true);
    expect(canSeeEvent(owner, event)).toBe(false);
    expect(canSeeEvent(other, event)).toBe(false);
    expect(canSeeEvent(viewer({}, ["k"]), event)).toBe(false);
  }
  expect(canSeeEvent(planner, visibilityOf("cost", "c", "elsewhere"))).toBe(false);
  expect(canSeeEvent(owner, released)).toBe(true);
  expect(canSeeEvent(planner, released)).toBe(true);
  expect(canSeeEvent(other, released)).toBe(false);
  expect(canSeeEvent(owner, visibilityOf("cost", null, null))).toBe(false);
});

test("FA-821 · T-28 · Prüfstand nur mit dem aktuellen Bearbeitungszugriff auf genau dieses Projekt und den Schrank", () => {
  const reader = viewer({}, ["c"]);
  const tester = { ...reader, inspectionCabinets: new Map([["p1", new Set(["c"])]]) };
  const event = visibilityOf("inspection", "c", "p1");
  expect(canSeeEvent(tester, event)).toBe(true);
  expect(canSeeEvent(reader, event)).toBe(false);
  expect(canSeeEvent(viewer({ companyType: "owner" }), event)).toBe(true);
  expect(canSeeEvent(tester, visibilityOf("inspection", "c", "p2"))).toBe(false);
  expect(canSeeEvent(tester, visibilityOf("inspection", "other", "p1"))).toBe(false);
});
