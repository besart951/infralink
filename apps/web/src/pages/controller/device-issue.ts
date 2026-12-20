import { isOneOf } from "@infralink/domain";
import type { Finding } from "@infralink/domain";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";
import type { ApiProblem } from "../../api/problem.ts";
import type { ListDraft } from "../../drafts/use-list-draft.ts";
import type { DraftField } from "./device-draft.ts";
import { deviceKey, draftRowOf, objectKey, parseNc, readOverride } from "./device-draft.ts";
import { EDIT_COLUMNS } from "./paste.ts";

const inlineFields = Object.values(EDIT_COLUMNS).map(({ field }) => field);
type InlineField = (typeof inlineFields)[number];
type CellFinding = Finding & {
  readonly cell?: {
    readonly key: string;
    readonly field: InlineField;
    readonly value: string | number | null | undefined;
  };
};

export type DeviceIssue =
  | { readonly kind: "missing" }
  | { readonly kind: "conflict" }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly invalidNc?: string;
      readonly findings?: ReadonlyArray<CellFinding>;
    };

/** Dieselbe NC kann verschieden geschrieben sein. PR-03 betrifft den zusammengesetzten Text. */
function checkedValue(
  field: InlineField,
  object: ObjectRowDto,
  detail: DeviceDetailDto,
  fields: ReadonlyMap<DraftField, string> | undefined,
  deviceText: string | undefined,
) {
  if (field === "nc") {
    const value = fields?.get(field);
    return value === undefined ? object.notificationClass : parseNc(value);
  }
  if (field === "stateText") {
    return fields?.get(field) ?? object.stateText ?? "";
  }
  const own = fields?.get("objectText") ?? draftRowOf(object, false, detail).objectText;
  const individual = readOverride(own) ?? deviceText ?? detail.device.textIndividual ?? "";
  return [individual.trim(), (fields?.get(field) ?? object.textFix).trim()]
    .filter(Boolean)
    .join(" ");
}

export function findingField(field: string | undefined, changedFix: boolean) {
  if (field === "notificationClass") {
    return "nc";
  }
  if (field === "description") {
    return changedFix ? "textFix" : "objectText";
  }
  return field;
}

/** Der Server prüft den gesendeten Stand. Während des PUT kann die Eingabe schon weiter sein. */
export function saveIssue(
  problem: ApiProblem | undefined,
  detail: DeviceDetailDto | undefined,
  sent: ReadonlyMap<string, ReadonlyMap<DraftField, string>>,
): DeviceIssue {
  if (problem?.code === "VERSION_CONFLICT") {
    return { kind: "conflict" };
  }
  const objects = new Map(detail?.objects.map((object) => [object.objectName, object]));
  const findings =
    problem?.findings.map((finding): CellFinding => {
      const { objectName, field } = finding.target;
      const object = objectName ? objects.get(objectName) : undefined;
      if (!detail || !object || finding.severity !== "blocks-save") {
        return finding;
      }
      const key = objectKey(object.fieldDeviceId, object.id);
      const fields = sent.get(key);
      const target = findingField(field, fields?.has("textFix") === true);
      if (!target || !isOneOf(inlineFields, target)) {
        return finding;
      }
      const deviceText = sent.get(deviceKey(detail.device.id))?.get("textIndividual");
      const value = checkedValue(target, object, detail, fields, deviceText);
      return { ...finding, cell: { key, field: target, value } };
    }) ?? [];
  return {
    kind: "error",
    findings,
    message: problem?.message ?? "Keine Verbindung. Bitte erneut speichern.",
  };
}

export function hasCellFinding(issue: DeviceIssue) {
  return (
    issue.kind === "error" && issue.findings?.some((finding) => finding.cell !== undefined) === true
  );
}

/** Nur korrigierte Zellen ausblenden. Rückgängig kann einen abgelehnten Wert wiederherstellen. */
export function currentIssue(
  issue: DeviceIssue | undefined,
  changes: ListDraft<DraftField>["changes"],
  detail: DeviceDetailDto,
): DeviceIssue | undefined {
  if (issue?.kind !== "error" || !issue.findings?.length || !hasCellFinding(issue)) {
    return issue;
  }
  const objects = new Map(
    detail.objects.map((object) => [objectKey(detail.device.id, object.id), object]),
  );
  const deviceText = changes.get(deviceKey(detail.device.id))?.fields.get("textIndividual");
  const findings = issue.findings.filter(({ cell }) => {
    if (!cell) {
      return true;
    }
    const object = objects.get(cell.key);
    const fields = changes.get(cell.key)?.fields;
    return (
      object &&
      fields?.get("active") !== "false" &&
      checkedValue(cell.field, object, detail, fields, deviceText) === cell.value
    );
  });
  if (!findings.length) {
    return undefined;
  }
  const message =
    findings.find((finding) => !finding.cell)?.message ?? "Bitte markierte Eingaben korrigieren.";
  return { ...issue, findings, message };
}
