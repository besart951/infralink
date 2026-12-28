import type { LiveEvent } from "@infralink/domain";
import type { QueryClient, QueryKey, QueryFilters } from "@tanstack/react-query";
import { materialKey } from "../api/material-queries.ts";
import { handoverKey } from "../api/handover-queries.ts";
import { labelKey } from "../api/label-queries.ts";
import { catalogKey } from "../api/catalog-queries.ts";
import { reviewsKey } from "../api/review-queries.ts";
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
/** Prüfansicht (M9): Kommentare, Revisionen, Bestätigungen. */
const REVIEW = new Set([
  "comment",
  "controller_revision",
  "deviation_confirmation",
  "ede_delivery",
  "ede_approval",
  "ede_comparison",
]);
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
  const pilots: Invalidation = { kind: "prefix", key: [...structureKey(tenantId), "pilots"] };
  if (event.entity === "pilot_entry") {
    return [pilots];
  }
  const costing: Invalidation = { kind: "prefix", key: [...structureKey(tenantId), "costing"] };
  if (["price_book", "cost_estimate", "customer_offer"].includes(event.entity)) {
    return [costing];
  }
  const handover: Invalidation = { kind: "prefix", key: handoverKey(tenantId) };
  const review: Invalidation = { kind: "prefix", key: reviewsKey(tenantId) };
  if (event.entity === "field_device_lock") {
    // Sperren ändern weder Befunde noch Abweichungen: die Prüfansicht bleibt (Review M9).
    return [{ kind: "devices", tenantId }];
  }
  if (DEVICES.has(event.entity)) {
    // Massenänderungen und Umbenennungen (Objektnamen) betreffen auch Zähler im Baum.
    return event.operation === "bulk-update" ||
      event.operation === "create" ||
      event.operation === "delete"
      ? [{ kind: "prefix", key: structureKey(tenantId) }, review]
      : [{ kind: "devices", tenantId }, review, handover];
  }
  if (event.entity === "b5_import") {
    // Ein Ereignis pro B5-Import: Struktur, Geräte, Projektvorlagen, Prüfansicht und B4-Anträge (6.2).
    return [
      { kind: "prefix", key: structureKey(tenantId) },
      review,
      { kind: "prefix", key: catalogKey(tenantId) },
    ];
  }
  if (
    event.entity === "sps_handover" ||
    event.entity === "inspection_round" ||
    event.entity === "acceptance_entry"
  ) {
    return [handover];
  }
  if (REVIEW.has(event.entity)) {
    if (event.entity === "ede_comparison") {
      return [review, pilots];
    }
    return event.entity === "comment" ? [review, handover] : [review];
  }
  if (
    event.entity === "hardware_plan" ||
    event.entity === "function_block" ||
    event.entity === "function_report"
  ) {
    const refresh: Array<Invalidation> = [{ kind: "devices", tenantId }, handover];
    if (event.entity === "function_report") {
      refresh.push(costing);
    }
    return refresh;
  }
  if (event.entity === "label_profile") {
    return [{ kind: "prefix", key: labelKey(tenantId) }];
  }
  const materials: Invalidation = { kind: "prefix", key: materialKey(tenantId) };
  if (event.entity === "article" || event.entity === "material_report") {
    return event.entity === "material_report" ? [materials, costing] : [materials];
  }
  if (event.entity === "project_schematic") {
    return [
      { kind: "prefix", key: [...structureKey(tenantId), "schematics"] },
      handover,
      materials,
    ];
  }
  if (event.entity === "project_template") {
    // Projektvorlagen: Liste im Projekt, «veraltet» an Geräten, Bestätigung in der Prüfansicht (ADR 0006).
    return [{ kind: "prefix", key: structureKey(tenantId) }, review];
  }
  if (STRUCTURE.has(event.entity)) {
    // Status und Kopfdaten des Controllers stehen auch in der Prüfansicht.
    return event.entity === "sps_controller"
      ? [{ kind: "prefix", key: structureKey(tenantId) }, review]
      : [{ kind: "prefix", key: structureKey(tenantId) }];
  }
  if (CATALOG.has(event.entity)) {
    const refresh: Array<Invalidation> = [{ kind: "prefix", key: catalogKey(tenantId) }, handover];
    // FA-707 · Die Optionen und Vorschauen im geöffneten Dialog liegen bei den Geräten.
    // Erst die Veröffentlichung ändert die gültige Basis der Projektvorlagen.
    const published =
      event.entity === "catalog_version" &&
      event.operation === "update" &&
      event.changedFields.includes("status");
    if (published || event.entity === "b4_request") {
      refresh.push({ kind: "devices", tenantId }, review);
    }
    if (published) {
      refresh.push({ kind: "prefix", key: [...structureKey(tenantId), "project-templates"] });
    }
    return refresh;
  }
  if (TENANCY.has(event.entity)) {
    return [
      pilots,
      { kind: "prefix", key: ["tenant", tenantId, "members"] },
      { kind: "prefix", key: ["tenant", tenantId, "companies"] },
      { kind: "prefix", key: ["me", "tenants"] },
      costing,
      materials,
      handover,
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

/** FA-707 · Eine verzögerte erste Antwort von vor der Publikation darf den neuen Stand nicht verdrängen. */
export function refreshAfterEvent(queryClient: QueryClient, tenantId: string, event: LiveEvent) {
  for (const target of invalidationsFor(tenantId, event)) {
    const scope: QueryFilters =
      target.kind === "devices"
        ? { predicate: (q) => isDeviceQuery(tenantId, q.queryKey) }
        : { queryKey: target.key };
    if (event.entity === "b4_request" || event.entity === "catalog_version") {
      // Bei der ersten Abfrage ohne Daten würde invalidateQueries das alte Promise weiterverwenden.
      void queryClient.cancelQueries({
        ...scope,
        fetchStatus: "fetching",
        predicate: (q) => q.state.data === undefined && (scope.predicate?.(q) ?? true),
      });
    }
    void queryClient.invalidateQueries(scope);
  }
}
