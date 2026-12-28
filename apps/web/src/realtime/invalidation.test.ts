import type { LiveEvent } from "@infralink/domain";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, test, vi } from "vite-plus/test";
import { listQuery, planQuery } from "../api/plan-queries.ts";
import { roomDevicesQuery } from "../api/structure-queries.ts";
import { invalidationsFor, isDeviceQuery, refreshAfterEvent } from "./invalidation.ts";

const T = "t1";

function event(entity: string, operation = "update"): LiveEvent {
  return {
    seq: 1,
    cursor: "1:1",
    entity,
    entityId: "e1",
    operation,
    version: 2,
    changedFields: ["name"],
    scope: null,
    actorId: null,
    visibility: { kind: "tenant" },
  };
}

describe("Live-Ereignisse aktualisieren den Cache (FA-707)", () => {
  test("T-05, T-09, FA-707 · Veröffentlichung erreicht den offenen Gerätedialog, Projektvorlagen und Befunde", () => {
    const refreshed = invalidationsFor(T, {
      ...event("catalog_version"),
      changedFields: ["status"],
    });
    expect(refreshed).toContainEqual({ kind: "devices", tenantId: T });
    expect(refreshed).toContainEqual({
      kind: "prefix",
      key: ["tenant", T, "structure", "project-templates"],
    });
    expect(refreshed).toContainEqual({ kind: "prefix", key: ["tenant", T, "review"] });
    expect(invalidationsFor(T, event("catalog_version", "create"))).not.toContainEqual({
      kind: "devices",
      tenantId: T,
    });
    expect(invalidationsFor(T, event("b4_request", "create"))).toContainEqual({
      kind: "devices",
      tenantId: T,
    });
    expect(invalidationsFor(T, event("b4_request"))).toContainEqual({
      kind: "prefix",
      key: ["tenant", T, "review"],
    });
  });

  test("FA-826 · Nur Pilotprotokolle neu laden", () => {
    expect(invalidationsFor(T, event("pilot_entry", "create"))).toEqual([
      { kind: "prefix", key: ["tenant", T, "structure", "pilots"] },
    ]);
  });
  test("FA-826 · geänderte Zugehörigkeit prüft den Zugriff auf Pilotprotokolle neu", () => {
    for (const name of ["tenant_member", "company"]) {
      expect(invalidationsFor(T, event(name))).toContainEqual({
        kind: "prefix",
        key: ["tenant", T, "structure", "pilots"],
      });
    }
  });
  test("Gruppenname lädt den Strukturbaum, Description nur Feldgeräte, Kataloge den Katalog", () => {
    expect(invalidationsFor(T, event("building_group"))).toEqual([
      { kind: "prefix", key: ["tenant", T, "structure"] },
    ]);
    expect(invalidationsFor(T, event("field_device"))).toEqual([
      { kind: "devices", tenantId: T },
      { kind: "prefix", key: ["tenant", T, "review"] },
      { kind: "prefix", key: ["tenant", T, "structure", "handovers"] },
    ]);
    expect(invalidationsFor(T, event("field_device_lock", "create"))).toEqual([
      { kind: "devices", tenantId: T },
    ]);
    expect(invalidationsFor(T, event("bacnet_object", "bulk-update"))).toEqual([
      { kind: "prefix", key: ["tenant", T, "structure"] },
      { kind: "prefix", key: ["tenant", T, "review"] },
    ]);
    expect(invalidationsFor(T, event("catalog_version"))).toEqual([
      { kind: "prefix", key: ["tenant", T, "catalog"] },
      { kind: "prefix", key: ["tenant", T, "structure", "handovers"] },
    ]);
    expect(invalidationsFor(T, event("unbekannt"))).toEqual([
      { kind: "prefix", key: ["tenant", T] },
    ]);
  });

  test("Kommentare, Revisionen und Bestätigungen laden die Prüfansicht, Sperren nicht (M9)", () => {
    for (const entity of [
      "comment",
      "controller_revision",
      "deviation_confirmation",
      "ede_delivery",
      "ede_approval",
      "ede_comparison",
    ]) {
      expect(invalidationsFor(T, event(entity, "create"))).toEqual([
        { kind: "prefix", key: ["tenant", T, "review"] },
        ...(entity === "ede_comparison"
          ? [{ kind: "prefix", key: ["tenant", T, "structure", "pilots"] }]
          : []),
        ...(entity === "comment"
          ? [{ kind: "prefix", key: ["tenant", T, "structure", "handovers"] }]
          : []),
      ]);
    }
    expect(invalidationsFor(T, event("sps_controller"))).toContainEqual({
      kind: "prefix",
      key: ["tenant", T, "review"],
    });
    expect(invalidationsFor(T, event("field_device_lock", "delete"))).toEqual([
      { kind: "devices", tenantId: T },
    ]);
  });

  test("Geräteabfragen erkennen", () => {
    expect(
      isDeviceQuery(T, ["tenant", T, "structure", "controller", "c1", "devices", "list"]),
    ).toBe(true);
    expect(isDeviceQuery(T, roomDevicesQuery(T, "r").queryKey)).toBe(true);
    expect(isDeviceQuery("t2", roomDevicesQuery(T, "r").queryKey)).toBe(false);
    expect(isDeviceQuery(T, ["tenant", T, "structure", "groups", "alle"])).toBe(false);
    expect(isDeviceQuery("t2", ["tenant", T, "structure", "controller", "c1", "devices"])).toBe(
      false,
    );
  });
});

test("FA-804 FA-805 · Planstand und Ist-I/O nur im passenden Mandanten auffrischen", () => {
  const scope = { tenantId: T, projectId: "project", planId: "plan" };
  const refresh = invalidationsFor(T, event("project_schematic"));
  const key = planQuery(scope).queryKey;
  expect(refresh).toEqual([
    { kind: "prefix", key: key.slice(0, 4) },
    { kind: "prefix", key: ["tenant", T, "structure", "handovers"] },
    { kind: "prefix", key: ["tenant", T, "structure", "materials"] },
  ]);
  expect(isDeviceQuery(T, key)).toBe(true);
  expect(isDeviceQuery("t2", key)).toBe(false);
  expect(isDeviceQuery(T, listQuery(scope).queryKey)).toBe(false);
});

test("FA-818 T-25 · geänderte Kommentare und Pläne aktualisieren die SPS-Übergabe", () => {
  for (const name of [
    "comment",
    "project_schematic",
    "sps_handover",
    "catalog_version",
    "bacnet_object",
    "hardware_plan",
  ]) {
    expect(invalidationsFor(T, event(name))).toContainEqual({
      kind: "prefix",
      key: ["tenant", T, "structure", "handovers"],
    });
  }
  expect(isDeviceQuery(T, ["tenant", T, "structure", "handovers", "c1"])).toBe(false);
  expect(isDeviceQuery("other", ["tenant", T, "structure", "handovers", "c1"])).toBe(false);
});

test("FA-819 · Der Materialauszug folgt Projektquellen und Artikelfreigaben", () => {
  for (const name of ["project_schematic", "material_report", "article"]) {
    expect(invalidationsFor(T, event(name))).toContainEqual({
      kind: "prefix",
      key: ["tenant", T, "structure", "materials"],
    });
  }
  expect(isDeviceQuery(T, ["tenant", T, "structure", "materials", "p", "devices"])).toBe(true);
});

test("FA-820 · Geschützte Firmenstände, Aktualisierung der Kalkulationsgrundlagen und Firmenwechsel", () => {
  for (const name of [
    "price_book",
    "cost_estimate",
    "customer_offer",
    "function_report",
    "material_report",
    "tenant_member",
  ]) {
    expect(invalidationsFor(T, event(name))).toContainEqual({
      kind: "prefix",
      key: ["tenant", T, "structure", "costing"],
    });
  }
});

test("FA-822 · Prüfung, Entscheid und Mitgliederwechsel aktualisieren die Abnahme", () => {
  for (const name of ["acceptance_entry", "inspection_round", "tenant_member"]) {
    expect(invalidationsFor(T, event(name))).toContainEqual({
      kind: "prefix",
      key: ["tenant", T, "structure", "handovers"],
    });
  }
});

test("T-05, FA-707 · Bei der Freigabe überholt die neue Abfrage eine verzögerte Erstantwort", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  let finish: ((value: string) => void) | undefined;
  const old = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const key = [
    "tenant",
    T,
    "structure",
    "controller",
    "c",
    "devices",
    "options",
    { plantId: "4211" },
  ];
  const load = vi
    .fn()
    .mockImplementationOnce(() => old)
    .mockResolvedValue("freigegeben");
  const observer = new QueryObserver(client, { queryKey: key, queryFn: load });
  const stop = observer.subscribe(() => undefined);
  try {
    expect(load).toHaveBeenCalledTimes(1);
    refreshAfterEvent(client, "anderer", {
      ...event("catalog_version"),
      changedFields: ["status"],
    });
    expect(load).toHaveBeenCalledTimes(1);
    refreshAfterEvent(client, T, { ...event("catalog_version"), changedFields: ["status"] });
    await vi.waitFor(() => expect(client.getQueryData(key)).toBe("freigegeben"));
    finish?.("gesperrt");
    await old;
    expect(client.getQueryData(key)).toBe("freigegeben");
  } finally {
    finish?.("gesperrt");
    stop();
    client.clear();
  }
});
