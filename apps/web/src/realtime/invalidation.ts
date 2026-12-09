import type { LiveEvent } from "@infralink/domain";
import type { QueryKey } from "@tanstack/react-query";
import { catalogKey } from "../api/catalog-queries.ts";
import { structureKey } from "../api/structure-queries.ts";

/** Welche Abfragen ein Live-Ereignis betrifft (FA-707, ADR 0004). */
export type Invalidation =
  | { readonly kind: "prefix"; readonly key: QueryKey }
  /** Nur Feldgeräte und Objekte (Liste, Detail, Objektseiten), nicht der ganze Strukturbaum. */
  | { readonly kind: "devices"; readonly tenantId: string };

const STRUCTURE = new Set([
  "building_group",
  "iws_code",
  "control_cabinet",
  "plant",
  "room",
  "sps_controller",
  "mstp_device",
  "project",
  "project_member",
]);
const DEVICES = new Set(["field_device", "bacnet_object", "field_device_lock"]);
/** Prüfen und Revisionen hängen unter den Feldgeräten (`reviewKey`), M9. */
const REVIEW = new Set(["comment", "controller_revision", "deviation_confirmation"]);
const CATALOG = new Set([
  "catalog_version",
  "object_data_template",
  "b4_combination",
  "b4_request",
]);
const TENANCY = new Set(["tenant", "tenant_member", "company"]);

/**
 * Ereignis → betroffene Abfragen. Kleine Änderungen laden die betroffenen Listen neu; eine Massenänderung ist ein
 * Ereignis und lädt den Bereich einmal (ADR 0001 Abschnitt 5). Inhalte kommen immer über die REST-API.
 */
export function invalidationsFor(tenantId: string, event: LiveEvent): ReadonlyArray<Invalidation> {
  if (DEVICES.has(event.entity)) {
    // Massenänderungen und Umbenennungen (Objektnamen) betreffen auch Zähler im Baum.
    return event.operation === "bulk-update" ||
      event.operation === "create" ||
      event.operation === "delete"
      ? event.entity === "field_device_lock"
        ? [{ kind: "devices", tenantId }]
        : [{ kind: "prefix", key: structureKey(tenantId) }]
      : [{ kind: "devices", tenantId }];
  }
  if (REVIEW.has(event.entity)) {
    return [{ kind: "devices", tenantId }];
  }
  if (STRUCTURE.has(event.entity)) {
    return [{ kind: "prefix", key: structureKey(tenantId) }];
  }
  if (CATALOG.has(event.entity)) {
    return [{ kind: "prefix", key: catalogKey(tenantId) }];
  }
  if (TENANCY.has(event.entity)) {
    return [
      { kind: "prefix", key: ["tenant", tenantId, "members"] },
      { kind: "prefix", key: ["tenant", tenantId, "companies"] },
      { kind: "prefix", key: ["me", "tenants"] },
    ];
  }
  // Unbekannte Art: lieber alles des Mandanten neu laden als etwas verpassen.
  return [{ kind: "prefix", key: ["tenant", tenantId] }];
}

/** Gehört die Abfrage zu Feldgeräten oder Objekten eines Controllers (`devicesKey`)? */
export function isDeviceQuery(tenantId: string, key: QueryKey): boolean {
  return (
    key[0] === "tenant" && key[1] === tenantId && key[2] === "structure" && key[5] === "devices"
  );
}
