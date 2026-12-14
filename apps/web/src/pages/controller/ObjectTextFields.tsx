import { composeDescription, DESCRIPTION_MAX_LENGTH, fillPlaceholders } from "@infralink/domain";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";
import type { MouseEvent } from "react";
import { useLayoutEffect, useRef } from "react";
import { Button, Field } from "../../design-system/index.ts";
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

export const OBJECT_TEXT_FIELDS = ["objectText", "alarmDefinition"] as const;

function inheritedAlarm(
  detail: DeviceDetailDto,
  object: ObjectRowDto,
  draft: ListDraft<DraftField>,
) {
  if (object.origin === "custom") {
    return "";
  }
  const address = addressOf(object);
  const template = detail.templateValues[address];
  const pattern = template?.["alarmPattern"];
  if (typeof pattern === "string") {
    const pending = draft.changes
      .get(placeholderKey(detail.device.id, address, "alarmDefinition"))
      ?.fields.get("placeholder");
    const values =
      pending === undefined
        ? (detail.device.placeholderValues[address]?.alarmDefinition ?? [])
        : pending.split(";");
    return fillPlaceholders(pattern, values);
  }
  return object.overrides.includes("alarmDefinition")
    ? String(template?.["alarmDefinition"] ?? "")
    : (object.alarmDefinition ?? "");
}

function valueLabel(value: string) {
  return value === "" ? "leer" : "«" + value + "»";
}

/** FA-505, FA-506: Die aufgeklappte Zeile verwendet denselben Entwurf wie die Liste. */
export function ObjectTextFields({
  detail,
  object,
  row,
  editable,
  draft,
  onChange,
  onResolved,
  onClose,
}: {
  readonly detail: DeviceDetailDto;
  readonly object: ObjectRowDto;
  readonly row: DraftRow;
  readonly editable: boolean;
  readonly draft: ListDraft<DraftField>;
  readonly onChange: (field: (typeof OBJECT_TEXT_FIELDS)[number], value: string) => void;
  readonly onResolved: () => void;
  readonly onClose: () => void;
}) {
  const id = detail.device.id;
  const key = objectKey(id, object.id);
  const deviceText = draft.value(deviceKey(id), deviceRowOf(detail), "textIndividual").trim();
  const alarm = inheritedAlarm(detail, object, draft);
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
    (element?.querySelector<HTMLElement>("input,button") ?? element)?.focus();
  }, [key]);
  return (
    <div
      ref={group}
      className="app-object-texts"
      role="group"
      aria-label={"Objekttexte " + object.objectName}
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
        {editable ? "Im Entwurf · Mit «Alle speichern» sichern." : "Dieses Objekt ist nur lesbar."}
      </span>
      <div className="app-form-row">
        {OBJECT_TEXT_FIELDS.map((field) => {
          const text = field === "objectText";
          const label = text ? "Text individuell am Objekt" : "Alarmdefinition";
          const source = text ? "Gerät" : object.origin === "custom" ? "Ohne Vorlage" : "Vorlage";
          const inherited = text ? deviceText : alarm;
          const own = readOverride(draft.value(key, row, field));
          const change = (value: string) => onChange(field, value);
          function apply(event: MouseEvent<HTMLButtonElement>, value: string) {
            event.currentTarget.closest("[data-object-text]")?.querySelector("input")?.focus();
            change(value);
            draft.endTyping();
          }
          const describe = (value: string) =>
            value === "" ? source + " übernehmen" : valueLabel(readOverride(value) ?? "");
          const effective = own ?? inherited;
          const hint =
            source +
            " · " +
            valueLabel(inherited) +
            " · " +
            (own === undefined ? "abgeleitet" : "eigener Wert") +
            (draft.isDirty(key, field) ? " · ungespeichert" : "");
          if (!editable) {
            return (
              <div key={field}>
                {label} · {valueLabel(effective)}
                <div className="il-field-hint">{hint}</div>
              </div>
            );
          }
          if (draft.isConflict(key, row, field)) {
            return (
              <div key={field}>
                <strong>{label}</strong>
                <ConflictCell
                  label={label}
                  mine={describe(draft.value(key, row, field))}
                  theirs={describe(row[field])}
                  onKeepMine={() => draft.keepMine(key, row, field)}
                  onTakeTheirs={() => draft.takeTheirs(key, field)}
                  onResolved={onResolved}
                />
              </div>
            );
          }
          return (
            <div key={field} data-object-text="">
              <Field
                label={label}
                value={effective}
                maxLength={text ? 120 : 2000}
                hint={hint}
                error={
                  text && description && !description.ok
                    ? "Description zu lang (PR-03). Text individuell oder Text fix auf zusammen höchstens " +
                      DESCRIPTION_MAX_LENGTH +
                      " Zeichen inklusive Bezeichnung und Leerzeichen kürzen."
                    : undefined
                }
                autoComplete="off"
                onChange={(event) => change(ownValue(event.target.value))}
              />
              <div className="app-row-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={own === undefined}
                  onClick={(event) => apply(event, "")}
                >
                  {text
                    ? "Gerätetext übernehmen"
                    : object.origin === "custom"
                      ? "Alarm entfernen"
                      : "Vorlage übernehmen"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={own === "" || (!text && effective === "")}
                  onClick={(event) => apply(event, ownValue(""))}
                >
                  {text ? "Objekttext leeren" : "Alarm leeren"}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      {description?.ok ? (
        <span className="il-field-hint">Description · {description.value}</span>
      ) : null}
      <Button size="sm" onClick={onClose}>
        Zuklappen
      </Button>
    </div>
  );
}
