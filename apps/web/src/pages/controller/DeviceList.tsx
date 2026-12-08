import type { EditScope } from "@infralink/domain";
import { BACNET_OBJECT_TYPES, isOneOf } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useState } from "react";
import type { DeviceDetailDto, DeviceSummaryDto, ObjectRowDto } from "../../api/device-queries.ts";
import { deviceDetailQuery } from "../../api/device-queries.ts";
import type { ObjectEditColumn, ObjectRow } from "../../design-system/index.ts";
import {
  Button,
  FieldDeviceRow,
  Flag,
  InlineInput,
  ObjectTable,
} from "../../design-system/index.ts";
import type { ListDraft } from "../../drafts/use-list-draft.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import type { DraftField, DraftRow } from "./device-draft.ts";
import {
  addressOf,
  deviceKey,
  deviceRowOf,
  draftRowOf,
  inactiveOptionalRow,
  objectKey,
  optionalKey,
  parseNc,
  placeholderKey,
  placeholderRowOf,
} from "./device-draft.ts";

export type DeviceIssue =
  | { readonly kind: "conflict" }
  | { readonly kind: "error"; readonly message: string };

export type DeviceActions = {
  readonly onEdit: (
    detail: DeviceDetailDto,
    key: string,
    row: DraftRow,
    field: DraftField,
    value: string,
  ) => void;
  readonly onDuplicate: (device: DeviceSummaryDto) => void;
  readonly onDelete: (device: DeviceSummaryDto) => void;
  readonly onSpec: (device: DeviceSummaryDto) => void;
  readonly onTemplateUpdate: (detail: DeviceDetailDto) => void;
  readonly onAddObject: (detail: DeviceDetailDto) => void;
  readonly onKeepOwn: (deviceId: string, version: number) => void;
  readonly onDiscardDevice: (deviceId: string) => void;
};

type Props = {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly devices: ReadonlyArray<DeviceSummaryDto>;
  readonly canEdit: ReadonlyArray<EditScope>;
  readonly draft: ListDraft<DraftField>;
  readonly issues: ReadonlyMap<string, DeviceIssue>;
  readonly actions: DeviceActions;
};

/** Hinweise in der Zeile: Vorlagenstand, B4-Status, Abweichungen und offene Platzhalter (FA-405, FA-406, PR-18). */
function subtitle(device: DeviceSummaryDto): string {
  const parts = [
    `${device.templatePattern} v${device.templateVersion}`,
    device.roomNumber ?? device.textIndividual ?? undefined,
    device.bmk ?? undefined,
  ];
  return parts.filter((part) => part !== undefined && part !== "").join(" · ");
}

function DeviceFlags({ device }: { readonly device: DeviceSummaryDto }) {
  const outdated =
    device.latestTemplateVersion !== null && device.latestTemplateVersion > device.templateVersion;
  return (
    <span className="il-td-flags app-device-flags">
      {device.b4 === "pending" ? <Flag kind="alarm">wartet auf B4-Freigabe</Flag> : null}
      {device.b4 === "retiring" ? <Flag kind="alarm">Kombination läuft aus</Flag> : null}
      {device.b4 === "missing" ? <Flag kind="alarm">PR-06 nicht in B4</Flag> : null}
      {outdated ? (
        <Flag kind="deviation">{`Vorlage v${device.latestTemplateVersion} verfügbar`}</Flag>
      ) : null}
      {device.deviationCount > 0 ? (
        <Flag kind="deviation">{`${device.deviationCount} Abw.`}</Flag>
      ) : null}
      {device.openPlaceholders > 0 ? (
        <Flag kind="u">{`${device.openPlaceholders} ??? offen`}</Flag>
      ) : null}
    </span>
  );
}

/** Feldgeräte als flache Zeilen; aufgeklappt lädt das Gerät seine Objekte (Pflichtenheft 4.5, FA-552). */
export function DeviceList({
  tenantId,
  controllerId,
  devices,
  canEdit,
  draft,
  issues,
  actions,
}: Props) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  return (
    <div className="app-device-list">
      {devices.map((device) => {
        const isOpen =
          open.has(device.id) ||
          [...draft.changes.keys()].some((key) => key.startsWith(`${device.id}/`));
        return (
          <FieldDeviceRow
            key={device.id}
            code={`${device.systemPart}${device.apparatus}${String(device.position).padStart(2, "0")}`}
            name={device.name}
            subtitle={subtitle(device)}
            objectCount={device.objectCount}
            open={isOpen}
            onToggle={(next) =>
              setOpen((current) => {
                const updated = new Set(current);
                if (next) {
                  updated.add(device.id);
                } else {
                  updated.delete(device.id);
                }
                return updated;
              })
            }
            onSpec={() => actions.onSpec(device)}
            onDuplicate={
              canEdit.includes("structure") ? () => actions.onDuplicate(device) : undefined
            }
            onDelete={canEdit.includes("structure") ? () => actions.onDelete(device) : undefined}
          >
            <DeviceFlags device={device} />
            <DeviceBody
              tenantId={tenantId}
              controllerId={controllerId}
              device={device}
              draft={draft}
              issue={issues.get(device.id)}
              actions={actions}
            />
          </FieldDeviceRow>
        );
      })}
    </div>
  );
}

function canEditObject(
  scopes: ReadonlyArray<EditScope>,
  object: ObjectRowDto | undefined,
): boolean {
  if (object === undefined) {
    return scopes.includes("p-object");
  }
  return scopes.includes(object.responsibility === "U" ? "u-object" : "p-object");
}

function DeviceBody({
  tenantId,
  controllerId,
  device,
  draft,
  issue,
  actions,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly device: DeviceSummaryDto;
  readonly draft: ListDraft<DraftField>;
  readonly issue: DeviceIssue | undefined;
  readonly actions: DeviceActions;
}) {
  const detail = useQuery(deviceDetailQuery(tenantId, controllerId, device.id));
  if (detail.isError) {
    return <LoadError error={detail.error} onRetry={() => void detail.refetch()} />;
  }
  const data = detail.data;
  if (data === undefined) {
    return <p className="il-td-meta app-device-loading">Objekte werden geladen …</p>;
  }
  const optionalAddresses = new Set(data.optionals.map((optional) => optional.address));
  const byKey = new Map<
    string,
    { readonly row: DraftRow; readonly object: ObjectRowDto | undefined }
  >();
  const rows: Array<ObjectRow> = data.objects.map((object) => {
    const key = objectKey(device.id, object.id);
    const optional = optionalAddresses.has(addressOf(object));
    const row = draftRowOf(object, optional);
    byKey.set(key, { row, object });
    const active = draft.value(key, row, "active");
    return {
      id: key,
      type: object.type,
      address: addressOf(object),
      name: object.objectName,
      description: object.description,
      stateText: object.stateText ?? undefined,
      nc: object.notificationClass ?? undefined,
      hw: object.hwPoints,
      alarm: object.alarmDefinition !== null,
      role: object.responsibility,
      deviation: object.origin === "custom" || object.overrides.length > 0,
      optional,
      active: active === "true",
    };
  });
  for (const optional of data.optionals) {
    if (data.device.enabledOptionals.includes(optional.address)) {
      continue;
    }
    const type = optional.address.slice(0, 2);
    if (!isOneOf(BACNET_OBJECT_TYPES, type)) {
      continue;
    }
    const key = optionalKey(device.id, optional.address);
    const row = inactiveOptionalRow(optional.textFix);
    byKey.set(key, { row, object: undefined });
    rows.push({
      id: key,
      type,
      address: optional.address,
      name: `${data.device.name}_${optional.address}`,
      description:
        optional.group === null ? optional.textFix : `${optional.textFix} ${optional.group}`,
      optional: true,
      active: draft.value(key, row, "active") === "true",
    });
  }

  const renderEdit = (row: ObjectRow, column: ObjectEditColumn): ReactNode => {
    const entry = row.id === undefined ? undefined : byKey.get(row.id);
    if (
      row.id === undefined ||
      entry?.object === undefined ||
      !canEditObject(data.canEdit, entry.object)
    ) {
      return undefined;
    }
    const key = row.id;
    const field: DraftField = column === "description" ? "textFix" : column;
    const value = draft.value(key, entry.row, field);
    const invalid = field === "nc" && parseNc(value) === undefined;
    const input = (
      <InlineInput
        aria-label={`${columnLabel(column)} ${row.name}`}
        value={value}
        dirty={draft.isDirty(key, field)}
        aria-invalid={invalid ? "true" : "false"}
        inputMode={field === "nc" ? "numeric" : undefined}
        size={field === "nc" ? 3 : Math.max(value.length, 12)}
        onChange={(event) => actions.onEdit(data, key, entry.row, field, event.target.value)}
      />
    );
    const templateField = field === "nc" ? "notificationClass" : field;
    const templateValue = data.templateValues[addressOf(entry.object)]?.[templateField];
    const hint =
      templateValue === undefined ? null : (
        <span className="il-field-hint app-template-value">
          Vorlage: {templateValue === null || templateValue === "" ? "leer" : String(templateValue)}
        </span>
      );
    if (column !== "description") {
      return hint === null ? (
        input
      ) : (
        <span className="app-description-edit">
          {input}
          {hint}
        </span>
      );
    }
    const prefix = row.description.slice(
      0,
      Math.max(0, row.description.length - entry.object.textFix.length),
    );
    return (
      <span className="app-description-edit">
        <span className="il-td-meta">{prefix}</span>
        {input}
        {hint}
      </span>
    );
  };

  const outdated = data.update;
  return (
    <>
      {issue?.kind === "conflict" ? (
        <p className="il-field-error app-row-issue" role="alert">
          Das Feldgerät wurde inzwischen geändert. Ihre Änderungen sind noch da.
          <span className="app-row-actions">
            <Button size="sm" onClick={() => actions.onKeepOwn(device.id, data.device.version)}>
              Meine Änderungen behalten
            </Button>
            <Button size="sm" variant="ghost" onClick={() => actions.onDiscardDevice(device.id)}>
              Verwerfen
            </Button>
          </span>
        </p>
      ) : null}
      {issue?.kind === "error" ? (
        <p className="il-field-error app-row-issue" role="alert">
          {issue.message}
        </p>
      ) : null}
      {data.findings.length === 0 ? null : (
        <details
          className="app-findings"
          open={data.findings.some((finding) => finding.severity === "blocks-save")}
        >
          <summary>
            {data.findings.length} Hinweis{data.findings.length === 1 ? "" : "e"} der Prüfregeln
          </summary>
          <ul>
            {findingKeys(data.findings).map(({ key, finding }) => (
              <li key={key}>
                <span className="il-mono">{finding.rule}</span> {finding.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      {outdated === null ? null : (
        <p className="app-template-update">
          Vorlage {device.templatePattern} v{outdated.latestVersion}:{" "}
          {outdated.changes
            .map((change) => `${change.address} ${changeLabel(change.kind)}`)
            .join(", ")}
          .
          {outdated.conflicts.length > 0
            ? ` Eigene Werte bleiben bei ${outdated.conflicts.map((conflict) => conflict.address).join(", ")}.`
            : ""}{" "}
          {data.canEdit.includes("structure") ? (
            <Button size="sm" variant="accent" onClick={() => actions.onTemplateUpdate(data)}>
              Update übernehmen
            </Button>
          ) : null}
        </p>
      )}
      <DeviceFields detail={data} draft={draft} actions={actions} />
      <ObjectTable
        rows={rows}
        renderEdit={renderEdit}
        onToggle={
          data.canEdit.includes("p-object")
            ? (row, active) => {
                const entry = row.id === undefined ? undefined : byKey.get(row.id);
                if (row.id !== undefined && entry !== undefined) {
                  actions.onEdit(data, row.id, entry.row, "active", active ? "true" : "false");
                }
              }
            : undefined
        }
      />
    </>
  );
}

/** Text individuell, BMK und Platzhalterwerte im selben Entwurf wie die Objekte (FA-505, FA-508, FA-511). */
function DeviceFields({
  detail,
  draft,
  actions,
}: {
  readonly detail: DeviceDetailDto;
  readonly draft: ListDraft<DraftField>;
  readonly actions: DeviceActions;
}) {
  const id = detail.device.id;
  const key = deviceKey(id);
  const row = deviceRowOf(detail);
  const structure = detail.canEdit.includes("structure");
  const execution = detail.canEdit.includes("execution-data");
  const open = new Map(
    detail.openPlaceholders.map((entry) => [`${entry.address}:${entry.field}`, entry]),
  );
  const stored = Object.entries(detail.device.placeholderValues).flatMap(([address, values]) =>
    (["alarmDefinition", "remark"] as const).flatMap((field) =>
      values[field] === undefined ? [] : [{ address, field }],
    ),
  );
  const placeholders = [
    ...detail.openPlaceholders.map((entry) => ({ address: entry.address, field: entry.field })),
    ...stored.filter((entry) => !open.has(`${entry.address}:${entry.field}`)),
  ];
  const text = (field: "textIndividual" | "bmk", label: string, editable: boolean) => (
    <label className="app-device-field">
      <span className="il-meta-label">{label}:</span>
      {editable ? (
        <InlineInput
          value={draft.value(key, row, field)}
          dirty={draft.isDirty(key, field)}
          size={Math.max(draft.value(key, row, field).length, 10)}
          onChange={(event) => actions.onEdit(detail, key, row, field, event.target.value)}
        />
      ) : (
        <span className="il-meta-value">{row[field] === "" ? "–" : row[field]}</span>
      )}
    </label>
  );
  return (
    <div className="app-device-fields">
      {text("textIndividual", "Text individuell", structure)}
      {text("bmk", "BMK", execution)}
      {placeholders.map(({ address, field }) => {
        const entryKey = placeholderKey(id, address, field);
        const entryRow = placeholderRowOf(detail, address, field);
        const pending = open.get(`${address}:${field}`);
        return (
          <label key={entryKey} className="app-device-field">
            <span className="il-meta-label">
              {address} {field === "alarmDefinition" ? "Alarm" : "Bemerkung"} «???»:
            </span>
            {execution ? (
              <InlineInput
                value={draft.value(entryKey, entryRow, "placeholder")}
                dirty={draft.isDirty(entryKey, "placeholder")}
                placeholder={
                  pending === undefined
                    ? undefined
                    : `${pending.open} Wert${pending.open === 1 ? "" : "e"}`
                }
                title={pending?.text}
                size={Math.max(draft.value(entryKey, entryRow, "placeholder").length, 10)}
                onChange={(event) =>
                  actions.onEdit(detail, entryKey, entryRow, "placeholder", event.target.value)
                }
              />
            ) : (
              <span className="il-meta-value">
                {entryRow.placeholder === "" ? "offen" : entryRow.placeholder}
              </span>
            )}
          </label>
        );
      })}
      {structure ? (
        <Button size="sm" variant="ghost" onClick={() => actions.onAddObject(detail)}>
          Eigenes Objekt …
        </Button>
      ) : null}
    </div>
  );
}

/** Stabile Schlüssel auch für gleichlautende Meldungen, z. B. zwei offene «???» im selben Objekt (PR-15). */
function findingKeys<
  T extends {
    readonly rule: string;
    readonly message: string;
    readonly target: { readonly objectName?: string };
  },
>(findings: ReadonlyArray<T>): ReadonlyArray<{ readonly key: string; readonly finding: T }> {
  const seen = new Map<string, number>();
  return findings.map((finding) => {
    const base = `${finding.rule}|${finding.target.objectName ?? ""}|${finding.message}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return { key: `${base}|${count}`, finding };
  });
}

function columnLabel(column: ObjectEditColumn): string {
  switch (column) {
    case "description":
      return "Text fix";
    case "stateText":
      return "Zustandstext";
    case "nc":
      return "Meldeklasse";
    default: {
      const unknown: never = column;
      return unknown;
    }
  }
}

function changeLabel(kind: "added" | "removed" | "changed"): string {
  switch (kind) {
    case "added":
      return "neu";
    case "removed":
      return "entfällt";
    case "changed":
      return "geändert";
    default: {
      const unknown: never = kind;
      return unknown;
    }
  }
}
