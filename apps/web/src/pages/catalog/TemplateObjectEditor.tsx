import {
  BACNET_OBJECT_TYPES,
  HW_POINTS,
  RESPONSIBILITIES,
  nextTemplateAddress,
  objectAddress,
  templateObjectsMessage,
} from "@infralink/domain";
import type { TemplateObjectsError } from "@infralink/domain";
import { useRef, useState, useId } from "react";
import type { TemplateDto } from "../../api/catalog-queries.ts";
import { Button, IconButton, InlineInput, Toggle, TypeBadge } from "../../design-system/index.ts";
import { TableScroll } from "../../shell/TableScroll.tsx";

type TemplateObject = TemplateDto["objects"][number];

const ANALOG = new Set(["AI", "AO", "AV"]);

export const EMPTY_OBJECT: TemplateObject = {
  type: "BI",
  address: 1,
  textFix: "",
  hwPoints: {},
  gmsVisible: true,
  optional: false,
  responsibility: "P",
};

/** Objekte einer Vorlage als Tabelle: Adresse, Text-Fix, Einheit, HW-Punkte als Anzahl (PR-20), Zuständigkeit. */
export function TemplateObjectEditor({
  originals,
  issue,
  notificationClasses,
  objects,
  onChange,
}: {
  /** Bestehende Katalogadressen bleiben stabil. Projektvarianten können frei bearbeitet werden. */
  readonly originals?: ReadonlyArray<TemplateObject>;
  readonly issue: TemplateObjectsError | undefined;
  readonly notificationClasses?: ReadonlyArray<number>;
  readonly objects: ReadonlyArray<TemplateObject>;
  readonly onChange: (objects: ReadonlyArray<TemplateObject>) => void;
}) {
  // Feste Schlüssel pro Zeile: Typ oder Adresse ändern darf die Zeile nicht neu aufbauen (Fokus, WCAG 2.1.1).
  const [keys, setKeys] = useState<ReadonlyArray<number>>(() => objects.map((_, at) => at));
  const nextKey = useRef(objects.length);
  const update = (index: number, patch: Partial<TemplateObject>) =>
    onChange(objects.map((object, at) => (at === index ? { ...object, ...patch } : object)));
  const pendingFocus = useRef<number | null>(null);
  const errorId = useId();
  const [initial] = useState(objects);
  const available = new Map(
    BACNET_OBJECT_TYPES.map(
      (type) => [type, nextTemplateAddress(objects, type, notificationClasses)] as const,
    ),
  );
  const defaultType =
    available.get("BI") !== undefined
      ? "BI"
      : BACNET_OBJECT_TYPES.find((type) => available.get(type) !== undefined);
  function addObject() {
    if (!defaultType || objects.length >= 200) {
      return;
    }
    const address = available.get(defaultType);
    if (address === undefined) {
      return;
    }
    pendingFocus.current = nextKey.current;
    setKeys([...keys, nextKey.current]);
    nextKey.current += 1;
    onChange([...objects, { ...EMPTY_OBJECT, type: defaultType, address }]);
  }
  return (
    <fieldset className="app-form app-fieldset">
      <legend className="il-panel-label">Objekte ({objects.length})</legend>
      <TableScroll label="Objekte der Vorlage">
        <table className="il-table app-table app-template-objects">
          <thead>
            <tr>
              <th scope="col">Typ</th>
              <th scope="col">Adr.</th>
              <th scope="col">Text-Fix</th>
              <th scope="col">Einheit</th>
              {HW_POINTS.map((point) => (
                <th key={point} scope="col">
                  {point}
                </th>
              ))}
              <th scope="col">Opt.</th>
              <th scope="col">Zust.</th>
              <th scope="col">
                <span className="il-visually-hidden">Entfernen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {objects.map((object, index) => {
              const name = objectAddress(object.type, object.address);
              const original = originals?.[index];
              const before = initial[keys[index] ?? -1];
              const addressError =
                issue &&
                (issue.code === "DUPLICATE_ADDRESS" ||
                  issue.code === "ADDRESS_RANGE" ||
                  issue.code === "B3") &&
                issue.address === name &&
                !original;
              const analog = ANALOG.has(object.type);
              return (
                <tr key={keys[index] ?? `extra-${index}`}>
                  <td>
                    {original ? (
                      <TypeBadge type={object.type} />
                    ) : (
                      <select
                        ref={(element) => {
                          if (element && pendingFocus.current === keys[index]) {
                            pendingFocus.current = null;
                            element.focus();
                          }
                        }}
                        className="il-select"
                        aria-label={`Typ von ${name}`}
                        data-dirty={before?.type !== object.type}
                        value={object.type}
                        onChange={(event) => {
                          const type = BACNET_OBJECT_TYPES.find(
                            (entry) => entry === event.target.value,
                          );
                          if (type !== undefined) {
                            const address = available.get(type);
                            if (address !== undefined) {
                              update(index, {
                                type,
                                address,
                                unit: ANALOG.has(type) ? object.unit : undefined,
                              });
                            }
                          }
                        }}
                      >
                        {BACNET_OBJECT_TYPES.map((type) => (
                          <option
                            key={type}
                            value={type}
                            disabled={object.type !== type && available.get(type) === undefined}
                          >
                            {type}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>
                    {original ? (
                      <span className="il-mono">{name}</span>
                    ) : (
                      <InlineInput
                        aria-label={`Adresse von ${name}`}
                        aria-invalid={addressError === true}
                        aria-describedby={addressError ? errorId : undefined}
                        dirty={before?.address !== object.address}
                        inputMode="numeric"
                        size={3}
                        value={object.address === 0 ? "" : String(object.address)}
                        onChange={(event) =>
                          update(index, {
                            address: /^\d{1,3}$/.test(event.target.value)
                              ? Number(event.target.value)
                              : 0,
                          })
                        }
                      />
                    )}
                  </td>
                  <td>
                    <InlineInput
                      aria-label={original ? `Text-Fix ${name}` : `Text-Fix von ${name}`}
                      className="app-template-text"
                      maxLength={120}
                      dirty={object.textFix !== before?.textFix}
                      value={object.textFix}
                      onChange={(event) => update(index, { textFix: event.target.value })}
                    />
                  </td>
                  <td>
                    {analog || originals === undefined ? (
                      <InlineInput
                        aria-label={original ? `Einheit ${name}` : `Einheit von ${name}`}
                        maxLength={20}
                        dirty={object.unit !== before?.unit}
                        size={5}
                        value={object.unit ?? ""}
                        onChange={(event) =>
                          update(index, {
                            unit: event.target.value === "" ? undefined : event.target.value,
                          })
                        }
                      />
                    ) : (
                      "–"
                    )}
                  </td>
                  {HW_POINTS.map((point) => {
                    const invalid =
                      issue?.code === "HW_POINTS" &&
                      issue.address === name &&
                      issue.point === point;
                    const count = object.hwPoints[point] ?? 0;
                    return (
                      <td key={point}>
                        <InlineInput
                          aria-label={`${point} von ${name}`}
                          aria-invalid={invalid}
                          aria-describedby={invalid ? errorId : undefined}
                          dirty={!before || count !== (before.hwPoints[point] ?? 0)}
                          inputMode="numeric"
                          className="app-template-count"
                          size={2}
                          defaultValue={String(before?.hwPoints[point] ?? 0)}
                          onChange={(event) => {
                            const raw = event.target.value;
                            update(index, {
                              hwPoints: {
                                ...object.hwPoints,
                                [point]: /^\d+$/.test(raw) ? Number(raw) : Number.NaN,
                              },
                            });
                          }}
                        />
                      </td>
                    );
                  })}
                  <td>
                    <Toggle
                      label={`${name} optional`}
                      data-dirty={before?.optional !== object.optional}
                      checked={object.optional}
                      onChange={(event) => update(index, { optional: event.target.checked })}
                    />
                  </td>
                  <td>
                    <select
                      className="il-select"
                      aria-label={`Zuständigkeit von ${name}`}
                      data-dirty={before?.responsibility !== object.responsibility}
                      value={object.responsibility}
                      onChange={(event) => {
                        const responsibility = RESPONSIBILITIES.find(
                          (entry) => entry === event.target.value,
                        );
                        if (responsibility !== undefined) {
                          update(index, { responsibility });
                        }
                      }}
                    >
                      {RESPONSIBILITIES.map((entry) => (
                        <option key={entry} value={entry}>
                          {entry}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {original ? null : (
                      <IconButton
                        icon="trash"
                        size="sm"
                        label={`${name} entfernen`}
                        onClick={() => {
                          setKeys(keys.filter((_, at) => at !== index));
                          onChange(objects.filter((_, at) => at !== index));
                        }}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      {issue ? (
        <p role="alert" className="il-field-error" id={errorId}>
          {templateObjectsMessage(issue)}
        </p>
      ) : null}
      <div>
        <Button
          type="button"
          size="sm"
          icon="plus"
          onClick={addObject}
          disabled={!defaultType || objects.length >= 200}
        >
          Objekt hinzufügen
        </Button>
        {objects.length >= 200 ? (
          <span className="il-field-hint">Höchstens 200 Objekte pro Vorlage.</span>
        ) : null}
      </div>
    </fieldset>
  );
}
