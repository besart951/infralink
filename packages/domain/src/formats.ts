import type { PlantCodeRange } from "./model.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";

/** Nummern- und Adressformate (Pflichtenheft 3.3, PR-08, PR-10, FA-207). */

export type PlantNumberError =
  | { readonly code: "PR-08"; readonly reason: "format"; readonly value: string }
  | { readonly code: "PR-08"; readonly reason: "zero-digit"; readonly value: string }
  | { readonly code: "PR-08"; readonly reason: "plant-type-range"; readonly plantCode: number };

/** Anlage der Medienschränke «UV Mieter/Partner»: alle tragen xxx 6500 (Nummerierungskatalog 2.2.6, 3.2). */
export const MEDIA_PLANT_CODE = 6500;

/** Schrank «xxx 0000 00» für Anlagen ohne Elektroschema im Archiv FZAG (Nummerierungskatalog 3.1). */
export const NO_SCHEMA_CABINET = 0;

/**
 * Anlagenummer: Gebäudegruppe (3) + Anlageart (2) + Laufnummer (2), keine Stelle 0,
 * Anlagecode in einem gültigen Anlageart-Bereich des Mandanten, z. B. 1111–1399 (PR-08). 228 2111 ist gültig.
 * Einzige Ausnahme ist 6500, die Anlage der Medienschränke.
 */
export function validatePlantNumber(
  buildingGroup: number,
  code: number,
  plantCodeRanges: ReadonlyArray<PlantCodeRange>,
): Result<string, PlantNumberError> {
  const number = validatePlantDigits(buildingGroup, code);
  if (!number.ok || code === MEDIA_PLANT_CODE) {
    return number;
  }
  const inRange = plantCodeRanges.some((range) => code >= range.from && code <= range.to);
  return inRange ? number : err({ code: "PR-08", reason: "plant-type-range", plantCode: code });
}

/** C3 benennt den Schrank, auch wenn das Blatt keine Geräte der ersten Anlage enthält. */
export function validatePlantDigits(
  buildingGroup: number,
  code: number,
): Result<string, PlantNumberError> {
  const value = `${String(buildingGroup).padStart(3, "0")}${code}`;
  if (!/^\d{7}$/.test(value)) {
    return err({ code: "PR-08", reason: "format", value });
  }
  if (code === MEDIA_PLANT_CODE) {
    return ok(`${value.slice(0, 3)} ${value.slice(3)}`);
  }
  if (value.includes("0")) {
    return err({ code: "PR-08", reason: "zero-digit", value });
  }
  return ok(`${value.slice(0, 3)} ${value.slice(3)}`);
}

export type SpecialNumberError =
  | { readonly code: "SPECIAL_NUMBER"; readonly reason: "media-plant" }
  | { readonly code: "SPECIAL_NUMBER"; readonly reason: "no-schema" };

/**
 * Passt eine Anlagenummer in den Schrank? 6500 gehört nur in Medienschränke, und ein Medienschrank führt nur die
 * Anlage 6500 (Nummerierungskatalog 2.3.1, 4). Der Schrank «0000 00» nimmt normale Anlagen auf.
 */
export function checkPlantInCabinet(
  cabinetFirstPlant: number,
  plantCode: number,
): Result<undefined, SpecialNumberError> {
  const media = cabinetFirstPlant === MEDIA_PLANT_CODE;
  return media === (plantCode === MEDIA_PLANT_CODE)
    ? ok(undefined)
    : err({ code: "SPECIAL_NUMBER", reason: "media-plant" });
}

/**
 * Erhält eine Anlage im Schrank eine tiefere Nummer als die erste Anlage, fragt InfraLink, ob die Schaltschrank-Nr.
 * sie übernimmt (FA-204, geklärt am 9.12.2026). Medienschränke und der Schrank ohne Elektroschema behalten ihre Nr.
 */
export function lowerThanFirstPlant(
  cabinet: { readonly firstPlant: number; readonly suffix: number },
  plantCode: number,
): boolean {
  return (
    cabinet.suffix === 0 &&
    cabinet.firstPlant !== NO_SCHEMA_CABINET &&
    cabinet.firstPlant !== MEDIA_PLANT_CODE &&
    plantCode < cabinet.firstPlant
  );
}

/** Teil der Schaltschrank-Nr. im Dateinamen: `1111`, beim Medienschrank `6500.01` (Pflichtenheft 6.4). */
export function cabinetFileNumber(cabinet: {
  readonly firstPlant: number;
  readonly suffix: number;
}): string {
  const plant = String(cabinet.firstPlant).padStart(4, "0");
  return cabinet.suffix === 0 ? plant : `${plant}.${String(cabinet.suffix).padStart(2, "0")}`;
}

export type CabinetNumber = {
  readonly buildingGroup: number;
  readonly firstPlant: number;
  /** 0 für «00», 1–99 für Medienschränke «.01». `firstPlant` 0: Schrank ohne Elektroschema «xxx 0000 00». */
  readonly suffix: number;
};

export type CabinetNumberError = { readonly code: "CABINET_NUMBER_FORMAT"; readonly value: string };

/**
 * Liest Schaltschrank-Nummern in den üblichen Schreibweisen: `228 1111 00`, `228_1111_00`, `228111100`,
 * Medienschrank `228 6500.01`.
 */
export function parseCabinetNumber(value: string): Result<CabinetNumber, CabinetNumberError> {
  const trimmed = value.trim();
  // Zusatz .01 bis .99 nur für Medienschränke der Anlageart 6500 (Pflichtenheft 3.3).
  const media = /^(\d{3})[\s_]?(6500)\.(\d{2})$/.exec(trimmed);
  if (
    media?.[1] !== undefined &&
    media[2] !== undefined &&
    media[3] !== undefined &&
    Number(media[3]) > 0
  ) {
    return ok({ buildingGroup: Number(media[1]), firstPlant: 6500, suffix: Number(media[3]) });
  }
  const normal = /^(\d{3})[\s_]?([1-9]\d{3}|0000)[\s_]?00$/.exec(trimmed);
  if (normal?.[1] !== undefined && normal[2] !== undefined) {
    return ok({ buildingGroup: Number(normal[1]), firstPlant: Number(normal[2]), suffix: 0 });
  }
  return err({ code: "CABINET_NUMBER_FORMAT", value });
}

/** Anzeigeform: `228 1111 00` bzw. Medienschrank `228 6500.01`. */
export function formatCabinetNumber(cabinet: CabinetNumber): string {
  const group = String(cabinet.buildingGroup).padStart(3, "0");
  // Vierstellig, damit der Schrank ohne Elektroschema «228 0000 00» lesbar bleibt.
  const plant = String(cabinet.firstPlant).padStart(4, "0");
  return cabinet.suffix === 0
    ? `${group} ${plant} 00`
    : `${group} ${plant}.${String(cabinet.suffix).padStart(2, "0")}`;
}

/** FA-207: Freitext aus dem Bestand darf unverändert bleiben, neue IDs sind dezimal. */
export function normalizeVlan(
  input: string | null,
  previous?: string | null,
): Result<string | null, { readonly code: "INVALID_VLAN" }> {
  const value = input?.trim() ?? "";
  if (!value) {
    return ok(null);
  }
  if (value === previous) {
    return ok(previous);
  }
  if (!/^\d{1,20}$/.test(value) || Number(value) < 1 || Number(value) > 4094) {
    return err({ code: "INVALID_VLAN" });
  }
  return ok(String(Number(value)));
}

export type Ipv4Error = {
  readonly code: "PR-10";
  readonly reason: "invalid-ipv4";
  readonly value: string;
};

/** IPv4 ohne führende Nullen: `010.014.147.110` wird `10.14.147.110` (FA-207). */
export function normalizeIpv4(value: string): Result<string, Ipv4Error> {
  const parts = value.trim().split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) {
    return err({ code: "PR-10", reason: "invalid-ipv4", value });
  }
  return ok(parts.map((part) => String(Number(part))).join("."));
}

function toInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => acc * 256 + Number(part), 0);
}

/** Ungültige Netzwerkangabe mit dem betroffenen Feld, damit die Oberfläche den Fehler dort zeigt. */
/** FA-207, PR-17 · Nur vollständige B5-Muster erkennen. Freie Beschreibungen und Ortsangaben bleiben gültig. */
export function isBpatPlaceholder(value: string): boolean {
  return /^(?:\(B-PAT\)(?:\s*\/\s*Bez\.\s*Anlagendatenbank)?|\?{3}|#N\/A|#NV|-)$/iu.test(
    value.trim(),
  );
}

export type NetworkError = {
  readonly code: "PR-10";
  readonly reason: "invalid-ipv4" | "invalid-subnet-mask";
  readonly field: keyof NetworkConfig;
  readonly value: string;
};

export type NetworkConfig = {
  readonly ipAddress: string;
  readonly subnetMask: string;
  readonly gateway: string;
};

/** PR-10: Auch bei unvollständigem Kopf muss die Maske zusammenhängende Einsen haben. */
export function normalizeNetworkField(
  field: keyof NetworkConfig,
  value: string,
): Result<string, NetworkError> {
  const parsed = normalizeIpv4(value);
  if (field !== "subnetMask") {
    return parsed.ok ? parsed : err({ ...parsed.error, field });
  }
  if (parsed.ok) {
    const inverted = (~toInt(parsed.value) >>> 0) + 1;
    if ((inverted & (inverted - 1)) === 0) {
      return parsed;
    }
  }
  return err({ code: "PR-10", field, reason: "invalid-subnet-mask", value });
}

export function networkFieldMessage(field: keyof NetworkConfig): string {
  switch (field) {
    case "ipAddress":
      return "Eine gültige IPv4-Adresse eingeben, z. B. 192.0.2.21.";
    case "gateway":
      return "Für das Gateway eine gültige IPv4-Adresse eingeben.";
    case "subnetMask":
      return "Eine gültige Subnetzmaske eingeben, z. B. 255.255.255.0.";
    default:
      return field satisfies never;
  }
}

export type NormalizedNetwork = NetworkConfig & {
  /** Gateway ausserhalb des Subnetzes ist eine Warnung, kein Fehler (PR-10). */
  readonly gatewayOutsideSubnet: boolean;
};

/**
 * Prüft und normiert IP-Adresse, Subnetzmaske und Gateway eines Controllers (PR-10).
 * Ungültige Adressen sind Fehler; ein Gateway ausserhalb des Subnetzes wird als Warnung markiert.
 */
export function normalizeNetwork(config: NetworkConfig): Result<NormalizedNetwork, NetworkError> {
  const ip = normalizeIpv4(config.ipAddress);
  if (!ip.ok) {
    return err({ ...ip.error, field: "ipAddress" });
  }
  const mask = normalizeNetworkField("subnetMask", config.subnetMask);
  if (!mask.ok) {
    return mask;
  }
  const maskInt = toInt(mask.value);
  const gateway = normalizeIpv4(config.gateway);
  if (!gateway.ok) {
    return err({ ...gateway.error, field: "gateway" });
  }
  const network = (toInt(ip.value) & maskInt) >>> 0;
  const gatewayNetwork = (toInt(gateway.value) & maskInt) >>> 0;
  return ok({
    ipAddress: ip.value,
    subnetMask: mask.value,
    gateway: gateway.value,
    gatewayOutsideSubnet: network !== gatewayNetwork,
  });
}
