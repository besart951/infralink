import { apiError } from "../http/api-error.ts";
import type { FieldDeviceError } from "./field-device.service.ts";
function scopeLabel(scope: string | undefined): string {
  switch (scope) {
    case "structure":
      return "Feldgeräte anlegen und ändern";
    case "p-object":
      return "P-Objekte bearbeiten";
    case "u-object":
      return "U-Objekte bearbeiten";
    case "execution-data":
      return "Ausführungsdaten bearbeiten";
    default:
      return "diese Änderung";
  }
}

/** Fachfehler in HTTP übersetzen; nur Controller werfen (AGENTS.md). */
export function fieldDeviceHttpError(error: FieldDeviceError): never {
  switch (error.code) {
    case "FORBIDDEN":
      throw apiError(
        403,
        "FORBIDDEN",
        `Im aktuellen Status des Controllers fehlt Ihnen das Recht für ${scopeLabel(error.scope)} (Pflichtenheft 2.3).`,
      );
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "VERSION_CONFLICT":
      throw apiError(
        409,
        "VERSION_CONFLICT",
        "Das Feldgerät wurde inzwischen geändert. Bitte neu laden.",
      );
    case "DUPLICATE":
      if (error.existingDeviceName) {
        const message = `Das Feldgerät «${error.existingDeviceName}» ist in diesem Controller bereits vorhanden.`;
        const hint = "Eine andere Position wählen.";
        throw apiError(409, "DUPLICATE", `${message} (PR-01) ${hint}`, [
          {
            rule: "PR-01",
            severity: "blocks-save",
            target: { fieldDevice: error.existingDeviceName, field: "position" },
            message,
            hint,
          },
        ]);
      }
      throw apiError(
        409,
        "DUPLICATE",
        error.constraint === "bacnet_object_name_uq"
          ? "Dieser Object Name ist im Mandanten schon vergeben (PR-01). Zuordnung und Position prüfen."
          : error.constraint === "field_device_name_uq"
            ? "Diesen Namen gibt es im Controller schon (PR-01). Eine andere Position wählen."
            : "Diesen Eintrag gibt es bereits.",
      );
    case "INVALID_REFERENCE":
      throw apiError(
        409,
        "INVALID_REFERENCE",
        "Ein Bezug ist ungültig, z. B. eine Anlage, die der Controller nicht steuert.",
      );
    case "CHECK_FAILED":
      if (error.constraint === "object_bmk_requires_hw") {
        throw apiError(
          422,
          "VALIDATION",
          "Ein Objekt-BMK ist nur bei HW-Punkten möglich. Das BMK des Feldgeräts verwenden.",
        );
      }
      throw apiError(422, "VALIDATION", "Ein Wert liegt ausserhalb des erlaubten Bereichs.");
    case "NO_CATALOG":
      throw apiError(409, "NO_CATALOG", "Es ist noch keine Katalogversion veröffentlicht.");
    case "PLANT_NOT_CONTROLLED":
      throw apiError(
        422,
        "PLANT_NOT_CONTROLLED",
        "Der Controller steuert diese Anlage nicht (FA-208).",
      );
    case "ROOM_MISSING":
      throw apiError(
        422,
        "ROOM_MISSING",
        `Raum/Zone ${error.room} gibt es in dieser Anlage noch nicht. Zuerst anlegen.`,
      );
    case "TEMPLATE_MISMATCH":
      throw apiError(
        422,
        "TEMPLATE_MISMATCH",
        `Vorlage ${error.pattern} passt nicht zu Anlageteil und Apparat.`,
      );
    case "PR-06":
      throw apiError(
        422,
        "PR-06",
        error.retiring
          ? "Diese Kombination ist in B4 auslaufend und für neue Feldgeräte nicht wählbar (FA-404)."
          : "Diese Kombination ist in B4 nicht definiert. Einen B4-Antrag stellen (FA-406).",
      );
    case "NO_FREE_POSITION":
      throw apiError(
        409,
        "NO_FREE_POSITION",
        "Für diesen Apparat ist keine Position 01–99 mehr frei.",
      );
    case "MATERIALIZE":
      if (error.error.code === "PR-03" && error.objectName) {
        const message = materializeMessage(error);
        throw apiError(422, "PR-03", message, [
          {
            rule: "PR-03",
            message,
            severity: "blocks-save",
            hint: "Text individuell oder Text fix kürzen.",
            target: { objectName: error.objectName, field: "description" },
          },
        ]);
      }
      throw apiError(422, error.error.code, materializeMessage(error));
    case "RULES":
      throw apiError(
        422,
        "RULES",
        error.findings[0]?.message ?? "Prüfregeln verletzt.",
        error.findings,
      );
    case "UP_TO_DATE":
      throw apiError(
        409,
        "UP_TO_DATE",
        "Das Feldgerät verwendet bereits die neueste Vorlagenversion.",
      );
    case "LOCKED":
      throw apiError(
        423,
        "LOCKED",
        `Das Feldgerät wird bearbeitet von ${error.holder.name === "" ? "einer anderen Person" : error.holder.name}.`,
      );
    default:
      return error satisfies never;
  }
}

function materializeMessage(error: Extract<FieldDeviceError, { code: "MATERIALIZE" }>): string {
  const detail = error.error;
  switch (detail.code) {
    case "PR-02":
      return `Der Name lässt sich nicht bilden: ${detail.segment} fehlt oder ist ungültig (PR-02).`;
    case "PR-03":
      return `Die Description von ${detail.address ?? "einem Objekt"} ist zu lang oder enthält einen Umbruch (PR-03).`;
    case "PR-12":
      return `Die Adresse ${detail.address} gibt es im Feldgerät schon (PR-12).`;
    case "ADDRESS":
      return `Die Adresse ${detail.address} ist ungültig: zweistellig, bei NC dreistellig.`;
    default:
      return detail satisfies never;
  }
}
