import {
  composeDescription,
  DESCRIPTION_MAX_LENGTH,
  fillPlaceholders,
  supportsObjectBmk,
} from "@infralink/domain";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";
import type { MouseEvent } from "react";
import { useId, useLayoutEffect, useRef } from "react";
import { Button, Field, Toggle } from "../../design-system/index.ts";
import type { ListDraft } from "../../drafts/use-list-draft.ts";
import { ConflictCell } from "./ConflictCell.tsx";
import type { DraftField, DraftRow } from "./device-draft.ts";
import {
  addressOf,
  descriptionPrefix,
  deviceKey,
  deviceRowOf,
  objectKey,
  ownValue,
  placeholderKey,
  readOverride,
} from "./device-draft.ts";

const TEXT_FIELDS = ["objectText", "alarmDefinition"] as const;
const EXECUTION_FIELDS = ["remark", "bmk"] as const;
export const OBJECT_FIELDS = [...TEXT_FIELDS, "gmsVisible", ...EXECUTION_FIELDS] as const;
type ObjectField = (typeof OBJECT_FIELDS)[number];
const LABELS = {
  objectText: "Text individuell am Objekt",
  alarmDefinition: "Alarmdefinition",
  gmsVisible: "GMS sichtbar",
  remark: "Bemerkung",
  bmk: "Objekt-BMK",
} as const satisfies Record<ObjectField, string>;

function templateText(
  detail: DeviceDetailDto,
  object: ObjectRowDto,
  draft: ListDraft<DraftField>,
  field: "alarmDefinition" | "remark",
) {
  if (object.origin === "custom") {
    return "";
  }
  const address = addressOf(object);
  const template = detail.templateValues[address];
  const pattern = template?.[field === "remark" ? "remarkPattern" : "alarmPattern"];
  if (typeof pattern === "string") {
    const pending = draft.changes
      .get(placeholderKey(detail.device.id, address, field))
      ?.fields.get("placeholder");
    const values =
      pending === undefined
        ? (detail.device.placeholderValues[address]?.[field] ?? [])
        : pending.split(";");
    return fillPlaceholders(pattern, values);
  }
  if (field === "remark") {
    return "";
  }
  return object.overrides.includes("alarmDefinition")
    ? String(template?.["alarmDefinition"] ?? "")
    : (object.alarmDefinition ?? "");
}

function valueLabel(value: string) {
  return value === "" ? "leer" : "«" + value + "»";
}

function visibleLabel(value: string) {
  return value === "true" ? "Ja" : "Nein";
}

function fieldSettings(
  field: ObjectField,
  base: string,
  own: string | undefined,
  source: string,
  hardware: boolean,
  custom: boolean,
) {
  switch (field) {
    case "gmsVisible":
      return {
        origin: custom
          ? "Eigenes Objekt"
          : "Vorlage · " + visibleLabel(base) + (own !== base ? " · abweichend" : ""),
        reset: custom ? undefined : "GMS wie Vorlage",
        clear: undefined,
      };
    case "bmk":
      return {
        origin:
          "Geräte-BMK " +
          valueLabel(base) +
          " · " +
          (hardware ? "Objekt-BMK gilt nur hier." : "Ohne HW-Punkte ist kein Objekt-BMK möglich."),
        reset: undefined,
        clear: "Objekt-BMK leeren",
      };
    case "alarmDefinition":
    case "remark":
    case "objectText":
      return {
        origin:
          source +
          " · " +
          valueLabel(base) +
          " · " +
          (own === undefined ? "abgeleitet" : "eigener Wert") +
          (own?.includes("???") && field !== "objectText"
            ? " · «???» direkt im Feld ersetzen."
            : ""),
        reset:
          field === "objectText"
            ? "Gerätetext übernehmen"
            : custom
              ? undefined
              : field === "remark"
                ? "Bemerkung wie Vorlage"
                : "Vorlage übernehmen",
        clear:
          field === "objectText"
            ? "Objekttext leeren"
            : field === "remark"
              ? "Bemerkung leeren"
              : "Alarm leeren",
      };
    default:
      return field satisfies never;
  }
}

type Props = {
  readonly detail: DeviceDetailDto;
  readonly object: ObjectRowDto;
  readonly row: DraftRow;
  readonly editable: boolean;
  readonly blocked?: string | undefined;
  readonly onFocusReady?: (element: HTMLElement | null) => void;
  readonly focus?: { readonly field: string | undefined } | undefined;
  readonly draft: ListDraft<DraftField>;
  readonly onChange: (field: ObjectField, value: string) => void;
  readonly onResolved: () => void;
  readonly onClose: () => void;
};

/** FA-505/506/510/511: Ein Entwurf pro Objekt. Die Rechte für Ausführungsdaten gelten auch bei P-Objekten. */
export function ObjectFields({
  detail,
  object,
  row,
  editable,
  blocked,
  focus,
  onFocusReady,
  draft,
  onChange,
  onResolved,
  onClose,
}: Props) {
  const id = detail.device.id;
  const key = objectKey(id, object.id);
  const deviceRow = deviceRowOf(detail);
  const deviceText = draft.value(deviceKey(id), deviceRow, "textIndividual").trim();
  const deviceBmk = draft.value(deviceKey(id), deviceRow, "bmk").trim();
  const hardware = supportsObjectBmk(object.hwPoints);
  const switchId = useId();
  const custom = object.origin === "custom";
  const gmsBase = detail.templateValues[addressOf(object)]?.["gmsVisible"];
  const templateGms = String(typeof gmsBase === "boolean" ? gmsBase : object.gmsVisible);
  const prefix = descriptionPrefix(
    object,
    readOverride(draft.value(key, row, "objectText")) ?? deviceText,
  );
  const description =
    prefix === undefined
      ? undefined
      : composeDescription({
          systemPartApparatusText: prefix,
          textFix: draft.value(key, row, "textFix"),
        });
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = group.current;
    const field = OBJECT_FIELDS.find((name) => name === focus?.field);
    const target = field
      ? element?.querySelector<HTMLElement>('[data-object-field="' + field + '"]')
      : undefined;
    const control =
      target?.querySelector<HTMLElement>("input,select,button") ??
      target ??
      element?.querySelector<HTMLElement>("input,select,button") ??
      element;
    if (onFocusReady) {
      onFocusReady(control);
    } else {
      control?.focus();
    }
  }, [key, focus, onFocusReady]);

  function renderField(field: ObjectField) {
    const label = LABELS[field];
    const visibility = field === "gmsVisible";
    const bmk = field === "bmk";
    const text = field === "objectText";
    const raw = draft.value(key, row, field);
    const usesRawValue = visibility || bmk;
    const base = visibility
      ? templateGms
      : bmk
        ? deviceBmk
        : text
          ? deviceText
          : templateText(detail, object, draft, field);
    const own = usesRawValue ? raw : readOverride(raw);
    const effective = own ?? base;
    const source = text ? "Gerät" : custom ? "Ohne Vorlage" : "Vorlage";
    const settings = fieldSettings(field, base, own, source, hardware, custom);
    const hint = settings.origin + (draft.isDirty(key, field) ? " · ungespeichert" : "");
    const describe = (value: string) => {
      if (visibility) {
        return visibleLabel(value);
      }
      if (bmk) {
        return valueLabel(value);
      }
      return value === "" ? source + " übernehmen" : valueLabel(readOverride(value) ?? "");
    };
    const execution = bmk || field === "remark";
    const allowed =
      !blocked &&
      (execution ? detail.canEdit.includes("execution-data") : editable) &&
      (!bmk || hardware);
    function apply(event: MouseEvent<HTMLButtonElement>, value: string) {
      event.currentTarget
        .closest("[data-object-field]")
        ?.querySelector<HTMLElement>("input,select")
        ?.focus();
      onChange(field, value);
      draft.endTyping();
    }
    if (!allowed) {
      return (
        <div key={field} data-object-field={field} tabIndex={-1}>
          {label} ·{" "}
          <span className={bmk ? "il-mono" : undefined}>
            {visibility ? visibleLabel(raw) : valueLabel(effective)}
          </span>
          <div className="il-field-hint">{hint}</div>
        </div>
      );
    }
    if (draft.isConflict(key, row, field)) {
      return (
        <div key={field} data-object-field={field}>
          <strong>{label}</strong>
          <ConflictCell
            label={label}
            mine={describe(raw)}
            theirs={describe(row[field])}
            onKeepMine={() => draft.keepMine(key, row, field)}
            onTakeTheirs={() => draft.takeTheirs(key, field)}
            onResolved={onResolved}
          />
        </div>
      );
    }
    const reset = visibility ? base : "";
    return (
      <div key={field} data-object-field={field}>
        {visibility ? (
          <div className="il-field">
            <label htmlFor={switchId}>{label}</label>
            <div className="app-gms-field">
              <Toggle
                id={switchId}
                label={label}
                checked={raw === "true"}
                aria-describedby={switchId + "-hint"}
                onChange={(event) => onChange(field, String(event.target.checked))}
              />
              <span>{visibleLabel(raw)}</span>
            </div>
            <span className="il-field-hint" id={switchId + "-hint"}>
              {hint}
            </span>
          </div>
        ) : (
          <Field
            mono={bmk}
            label={label}
            value={effective}
            hint={hint}
            autoComplete="off"
            maxLength={bmk ? 40 : text ? 120 : 2000}
            error={
              text && description && !description.ok
                ? "Description zu lang (PR-03). Text individuell oder Text fix auf zusammen höchstens " +
                  DESCRIPTION_MAX_LENGTH +
                  " Zeichen inklusive Bezeichnung und Leerzeichen kürzen."
                : undefined
            }
            onChange={(event) =>
              onChange(field, usesRawValue ? event.target.value : ownValue(event.target.value))
            }
          />
        )}
        <div className="app-row-actions">
          {settings.reset ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={raw === reset}
              onClick={(event) => apply(event, reset)}
            >
              {settings.reset}
            </Button>
          ) : null}
          {settings.clear ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={own === "" || (!text && effective === "")}
              onClick={(event) => apply(event, bmk ? "" : ownValue(""))}
            >
              {settings.clear}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  const execution = detail.canEdit.includes("execution-data");
  const access =
    blocked ??
    (!editable && !execution
      ? "Nur lesbar · Ihre Rolle darf in dieser Phase keine Objektwerte ändern."
      : !editable
        ? "Nur Bemerkung und zulässiges Objekt-BMK bearbeitbar. Texte und GMS sind für diese Zuständigkeit gesperrt."
        : !execution
          ? "Bemerkung und BMK sind für Ihre Rolle in dieser Phase nur lesbar."
          : "");
  return (
    <div
      ref={group}
      className="app-object-texts"
      role="group"
      aria-label={"Objekt bearbeiten " + object.objectName}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <span className="il-mono">{object.objectName}</span>
      <span className="il-field-hint">
        {access}{" "}
        {!blocked && (editable || execution) ? "Änderungen mit «Alle speichern» sichern." : ""}
      </span>
      <div className="app-form-row">{TEXT_FIELDS.map(renderField)}</div>
      {description?.ok ? (
        <span className="il-field-hint">Description · {description.value}</span>
      ) : null}
      <div className="app-form-row">
        {renderField("gmsVisible")}
        {EXECUTION_FIELDS.map(renderField)}
      </div>
      <span className="il-field-hint">
        Phase 5 · Ein BMK am Feldgerät genügt für alle HW-Objekte. Andernfalls benötigt jedes
        HW-Objekt ein eigenes BMK (PR-17).
      </span>
      <Button size="sm" onClick={onClose}>
        Zuklappen
      </Button>
    </div>
  );
}
