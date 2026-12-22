import type { LiveEvent } from "@infralink/domain";
import { describe, expect, test } from "vite-plus/test";
import { roomDevicesQuery } from "../api/structure-queries.ts";
import { invalidationsFor, isDeviceQuery } from "./invalidation.ts";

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
  test("Gruppenname lädt den Strukturbaum, Description nur Feldgeräte, Kataloge den Katalog", () => {
    expect(invalidationsFor(T, event("building_group"))).toEqual([
      { kind: "prefix", key: ["tenant", T, "structure"] },
    ]);
    expect(invalidationsFor(T, event("field_device"))).toEqual([
      { kind: "devices", tenantId: T },
      { kind: "prefix", key: ["tenant", T, "review"] },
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
    ]);
    expect(invalidationsFor(T, event("unbekannt"))).toEqual([
      { kind: "prefix", key: ["tenant", T] },
    ]);
  });

  test("Kommentare, Revisionen und Bestätigungen laden die Prüfansicht, Sperren nicht (M9)", () => {
    for (const entity of ["comment", "controller_revision", "deviation_confirmation"]) {
      expect(invalidationsFor(T, event(entity, "create"))).toEqual([
        { kind: "prefix", key: ["tenant", T, "review"] },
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
