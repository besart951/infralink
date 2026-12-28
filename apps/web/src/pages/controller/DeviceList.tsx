import type { ReviewTarget } from "./ReviewFindings.tsx";
import type { ObjectTarget } from "./ObjectList.tsx";
import type { EditScope, LockHolder } from "@infralink/domain";
import {
  BACNET_OBJECT_TYPES,
  countPlaceholders,
  fillPlaceholders,
  hasNcAddressConflict,
  isOneOf,
  isRoomOrZone,
} from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { LabelDialog } from "../labels/DeviceLabels.tsx";
import { DeviceSiteButton } from "../schematics/PlanPortfolio.tsx";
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
import { ObjectFields, OBJECT_FIELDS } from "./ObjectFields.tsx";
import { ConflictCell } from "./ConflictCell.tsx";
import { PasteDialog } from "./PasteDialog.tsx";
import type { PasteSource } from "./PasteDialog.tsx";
import { EDIT_COLUMNS, parseCells } from "./paste.ts";
import type { DraftEdit, ListDraft } from "../../drafts/use-list-draft.ts";
import { ObjectFlagHelp } from "./ObjectFlagHelp.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { useDeviceLock } from "../../realtime/use-device-lock.ts";
import type { DraftField, DraftRow } from "./device-draft.ts";
import {
  addressOf,
  descriptionPrefix,
  changedPlaceholders,
  deviceKey,
  deviceRowOf,
  draftRowOf,
  inactiveOptionalRow,
  objectKey,
  optionalKey,
  parseNc,
  placeholderKey,
  placeholderRowOf,
  readOverride,
} from "./device-draft.ts";
import type { DeviceIssue } from "./device-issue.ts";
import { currentIssue, findingField, hasCellFinding } from "./device-issue.ts";

export type DeviceActions = {
  readonly onPasteCells: (
    detail: DeviceDetailDto,
    cells: ReadonlyArray<DraftEdit<DraftField>>,
  ) => void;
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
  readonly onResolveVersion: (deviceId: string, version: number) => void;
  readonly onDiscardDevice: ((deviceId: string) => void) | undefined;
  /** Anzahl ungelöster Konflikte eines Geräts (FA-708); «Alle speichern» wartet, bis alle gelöst sind. */
  readonly onConflicts: (deviceId: string, count: number) => void;
  /** Gerät mit Fokus, für die Präsenz (Pflichtenheft 7.4). */
  readonly onActive: (deviceId: string) => void;
};

function isElement(target: EventTarget): target is Element {
  return "nodeType" in target && target.nodeType === Node.ELEMENT_NODE;
}

// Beschriftungen, Scrollen und Textauswahl in der Objekttabelle brauchen keine Gerätesperre (FA-706).
function isOutsideDeviceEditing(target: EventTarget) {
  if (isElement(target) && target.closest("[data-device-information]")) {
    return true;
  }
  return (
    isElement(target) &&
    target.closest(".app-object-scroll") !== null &&
    (target.closest(".app-flag-info") !== null ||
      target.closest("input, textarea, select, button, label") === null)
  );
}

// FA-706/707: Der Klick oder Tastendruck gibt das Ziel genau einmal vor. Beim
// Nachladen kann dasselbe Feld nochmals montiert werden. Es darf dann weder
// den aktuellen Fokus übernehmen noch eine neue Sperre auslösen.
type FocusRequest = ObjectTarget | ReviewTarget | { readonly field: string | undefined };
function useRequestedFocus(request: FocusRequest | undefined) {
  const handled = useRef<FocusRequest | undefined>(undefined);
  return useCallback(
    (element: HTMLElement | null) => {
      if (!element || !request || handled.current === request) {
        return;
      }
      handled.current = request;
      const input = element.matches("label,.app-object-target")
        ? element.querySelector<HTMLElement>("input:enabled,select:enabled,button:enabled")
        : undefined;
      (input ?? element).focus();
    },
    [request],
  );
}

type Props = {
  readonly phaseLocked?: boolean;
  readonly target: ObjectTarget | ReviewTarget | undefined;
  readonly onBack: () => void;
  readonly tenantId: string;
  readonly controllerId: string;
  readonly devices: ReadonlyArray<DeviceSummaryDto>;
  readonly canEdit: ReadonlyArray<EditScope>;
  readonly saving?: boolean;
  readonly draft: ListDraft<DraftField>;
  readonly issues: ReadonlyMap<string, DeviceIssue>;
  readonly actions: DeviceActions;
  /** Eigenes Konto: eine Sperre von mir macht das Gerät nicht lesend. */
  readonly userId: string | undefined;
};

/** Hinweise in der Zeile: Vorlagenstand, B4-Status, Abweichungen und offene Platzhalter (FA-405, FA-406, PR-18). */
function subtitle(device: DeviceSummaryDto): string {
  const parts = [
    `${device.templateLabel} v${device.templateVersion}`,
    isRoomOrZone(device.systemPart)
      ? device.roomNumber
        ? `Raum-Nr. ${device.roomNumber}`
        : "Raum-Nr. offen"
      : (device.roomNumber ?? device.textIndividual ?? undefined),
    device.bmk ?? undefined,
  ];
  return parts.filter((part) => part !== undefined && part !== "").join(" · ");
}

function DeviceFlags({
  device,
  userId,
}: {
  readonly device: DeviceSummaryDto;
  readonly userId: string | undefined;
}) {
  const outdated =
    device.latestTemplateVersion !== null && device.latestTemplateVersion > device.templateVersion;
  return (
    <span className="il-td-flags app-device-flags">
      {device.lockedBy !== null && device.lockedBy.userId !== userId ? (
        <Flag kind="hw">{`wird bearbeitet von ${device.lockedBy.name}`}</Flag>
      ) : null}
      {device.b4 === "pending" ? <Flag kind="alarm">wartet auf B4-Freigabe</Flag> : null}
      {device.b4 === "retiring" ? <Flag kind="alarm">Kombination läuft aus</Flag> : null}
      {device.b4 === "missing" ? <Flag kind="alarm">Kombination fehlt in B4</Flag> : null}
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
  saving = false,
  phaseLocked = false,
  target,
  onBack,
  tenantId,
  controllerId,
  devices,
  canEdit,
  draft,
  issues,
  actions,
  userId,
}: Props) {
  const [labelsFor, openLabels] = useState<string>();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  if (devices.length === 0) {
    return null;
  }
  return (
    <div className="app-device-list" aria-busy={saving}>
      <table className="app-device-table">
        <caption className="il-visually-hidden">Feldgeräte</caption>
        <colgroup>
          <col className="app-col-equipment" />
          <col className="app-col-system" />
          <col />
          <col className="app-col-total" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Feldgerät (ID)</th>
            <th scope="col">Zuständigkeit / System</th>
            <th scope="col">Typ / Variante</th>
            <th scope="col">Objekte</th>
          </tr>
        </thead>
        {devices.map((device) => {
          const isOpen =
            target?.deviceId === device.id ||
            open.has(device.id) ||
            [...draft.changes.keys()].some((key) => key.startsWith(`${device.id}/`));
          return (
            <FieldDeviceRow
              layout="table"
              key={device.id}
              code={`${device.systemPart}${device.apparatus}${String(device.position).padStart(2, "0")}`}
              name={device.name}
              responsibility={device.responsibility}
              subtitle={subtitle(device)}
              objectCount={device.objectCount}
              open={isOpen}
              onToggle={(next) =>
                target?.deviceId === device.id
                  ? onBack()
                  : setOpen((current) => {
                      const updated = new Set(current);
                      if (next) {
                        updated.add(device.id);
                      } else {
                        updated.delete(device.id);
                      }
                      return updated;
                    })
              }
              onSpec={saving ? undefined : () => actions.onSpec(device)}
              onDuplicate={
                !saving && canEdit.includes("structure")
                  ? () => actions.onDuplicate(device)
                  : undefined
              }
              onDelete={
                !saving && canEdit.includes("structure")
                  ? () => actions.onDelete(device)
                  : undefined
              }
            >
              <DeviceFlags device={device} userId={userId} />
              <DeviceBody
                onLabels={openLabels}
                saving={saving}
                phaseLocked={phaseLocked}
                target={target?.deviceId === device.id ? target : undefined}
                lockedBy={
                  device.lockedBy !== null && device.lockedBy.userId !== userId
                    ? device.lockedBy
                    : undefined
                }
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
      </table>
      {labelsFor ? (
        <LabelDialog
          scope={{ tenantId, controllerId, deviceId: labelsFor }}
          close={() => openLabels(undefined)}
        />
      ) : null}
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
  onLabels,
  saving,
  phaseLocked,
  target,
  tenantId,
  controllerId,
  device,
  draft,
  issue: reportedIssue,
  actions,
  lockedBy,
}: {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly onLabels: (id: string) => void;
  readonly device: DeviceSummaryDto;
  readonly draft: ListDraft<DraftField>;
  readonly phaseLocked: boolean;
  readonly saving: boolean;
  readonly issue: DeviceIssue | undefined;
  readonly actions: DeviceActions;
  readonly lockedBy: LockHolder | undefined;
  readonly target: ObjectTarget | ReviewTarget | undefined;
}) {
  const [seenTarget, setSeenTarget] = useState<ObjectTarget | ReviewTarget>();
  const [editing, setEditing] = useState<string>();
  const [focusField, setFocusField] = useState<{ field: string | undefined }>();
  const focusTarget = useRequestedFocus(target);
  const focusDetail = useRequestedFocus(focusField);
  const [blockedOption, setBlockedOption] = useState<string>();
  const [paste, setPaste] = useState<PasteSource>();
  const detail = useQuery({
    ...deviceDetailQuery(tenantId, controllerId, device.id),
    refetchOnMount: (query) =>
      query.state.data && query.state.data.device.version < device.version ? "always" : true,
  });
  const hasDraft = [...draft.changes.keys()].some((key) => key.startsWith(`${device.id}/`));
  const lock = useDeviceLock(device.id, {
    enabled: (detail.data?.canEdit.length ?? 0) > 0,
    keep: hasDraft,
    serverHolderId: device.lockedBy?.userId,
  });
  const holder = lockedBy ?? lock.deniedBy;
  const lastFocus = useRef<{
    field: HTMLElement;
    cell: HTMLElement | null;
    body: HTMLElement;
  } | null>(null);
  // Eine Sperre oder ein Konflikt kann das fokussierte Eingabefeld ersetzen (FA-706, FA-708).
  useLayoutEffect(() => {
    const last = lastFocus.current;
    if (!last) {
      return;
    }
    if (
      !holder &&
      last.field === document.activeElement &&
      last.field.hasAttribute("data-lock-status")
    ) {
      last.body.focus();
      return;
    }
    if (last.field.isConnected) {
      return;
    }
    lastFocus.current = null;
    if (document.activeElement !== document.body || !last.body.isConnected) {
      return;
    }
    const next =
      last.body.querySelector<HTMLElement>("[data-lock-holder]") ??
      last.cell?.querySelector<HTMLElement>("input:enabled,button:enabled") ??
      last.body.querySelector<HTMLElement>(".app-conflict button") ??
      last.body;
    next.focus();
  });
  const conflicts = detail.data === undefined ? [] : conflictsOf(detail.data, draft);
  const conflictCount = conflicts.length;
  const { onConflicts } = actions;
  useEffect(() => {
    onConflicts(device.id, conflictCount);
  }, [onConflicts, device.id, conflictCount]);
  useEffect(() => () => onConflicts(device.id, 0), [onConflicts, device.id]);
  if (detail.isError) {
    return <LoadError error={detail.error} onRetry={() => void detail.refetch()} />;
  }
  const loaded = detail.data;
  // FA-708: Beim Aufklappen kann die Liste nach einer Änderung (z. B. Spezifikation)
  // bereits aktueller sein als das zwischengespeicherte Detail. Bestehende Entwürfe
  // bleiben mit ihrer ursprünglichen Version für die Konfliktauflösung sichtbar.
  if (loaded === undefined || (!hasDraft && loaded.device.version < device.version)) {
    if (loaded && detail.isFetchedAfterMount && !detail.isFetching) {
      return (
        <p role="alert">
          Die Objektliste ist veraltet.{" "}
          <Button onClick={() => void detail.refetch()}>Erneut laden</Button>
        </p>
      );
    }
    return (
      <p role="status" className="il-td-meta app-device-loading">
        Objekte werden geladen …
      </p>
    );
  }
  // Bearbeitet jemand anderes das Gerät, ist es hier nur lesend (FA-706); der Server prüft trotzdem.
  const issue = currentIssue(reportedIssue, draft.changes, loaded);
  const data = holder === undefined ? loaded : { ...loaded, canEdit: [] };
  const reviewTarget = target && "objectName" in target ? target : undefined;
  const matches =
    reviewTarget?.objectName === undefined
      ? []
      : data.objects.filter((entry) => entry.objectName === reviewTarget.objectName);
  const matched = matches.length === 1 ? matches[0] : undefined;
  const focusObjectId = target && "objectId" in target ? target.objectId : matched?.id;
  const focusId = focusObjectId === undefined ? undefined : objectKey(device.id, focusObjectId);
  const focusColumn =
    reviewTarget?.field === "notificationClass"
      ? "nc"
      : reviewTarget?.field === "stateText"
        ? "stateText"
        : "description";
  const placeholder =
    reviewTarget && (reviewTarget.field === "alarmDefinition" || reviewTarget.field === "remark")
      ? matched
      : undefined;
  const placeholderAddress = placeholder ? addressOf(placeholder) : undefined;
  const placeholderOwn =
    placeholder &&
    placeholderAddress &&
    reviewTarget &&
    (reviewTarget.field === "alarmDefinition" || reviewTarget.field === "remark") &&
    draft.value(
      objectKey(device.id, placeholder.id),
      draftRowOf(placeholder, false, data),
      reviewTarget.field,
    ) !== "";
  const focusPlaceholder =
    !placeholderOwn &&
    placeholderAddress &&
    (data.openPlaceholders.some(
      (entry) => entry.address === placeholderAddress && entry.field === reviewTarget?.field,
    ) ||
      data.device.placeholderValues[placeholderAddress]?.[
        reviewTarget?.field === "remark" ? "remark" : "alarmDefinition"
      ] !== undefined)
      ? placeholderAddress
      : undefined;
  if (target !== seenTarget) {
    setSeenTarget(target);
    const field = reviewTarget?.field;
    if (focusId && !focusPlaceholder && OBJECT_FIELDS.some((name) => name === field)) {
      setFocusField({ field });
      setEditing(focusId);
    }
  }
  const optionalAddresses = new Set(data.optionals.map((optional) => optional.address));
  const byKey = new Map<
    string,
    { readonly row: DraftRow; readonly object: ObjectRowDto | undefined }
  >();
  const deviceText = draft.value(deviceKey(device.id), deviceRowOf(data), "textIndividual").trim();
  const rows: Array<ObjectRow> = data.objects.map((object) => {
    const key = objectKey(device.id, object.id);
    const optional = optionalAddresses.has(addressOf(object));
    const row = draftRowOf(object, optional, data);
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
      (row.optional && !row.active) ||
      !canEditObject(data.canEdit, entry.object)
    ) {
      return undefined;
    }
    const key = row.id;
    const { field, label } = EDIT_COLUMNS[column];
    const value = draft.value(key, entry.row, field);
    const nc = field === "nc" ? parseNc(value) : null;
    const formatError =
      nc === undefined
        ? "0–255 oder leer (PR-14)."
        : hasNcAddressConflict(entry.object, nc)
          ? `${entry.object.address} oder leer (PR-14).`
          : undefined;
    const messages =
      issue?.kind === "error"
        ? issue.findings
            ?.filter(({ cell }) => cell?.key === key && cell.field === field)
            .map(({ message, hint, rule }) => [message, hint, "(" + rule + ")"].join(" "))
        : undefined;
    const message = formatError ?? (messages?.length ? messages.join(" ") : undefined);
    const invalid = message !== undefined;
    const templateField = field === "nc" ? "notificationClass" : field;
    const templateValue = data.templateValues[addressOf(entry.object)]?.[templateField];
    const id = "object-" + key + "-" + field;
    const hintId = templateValue === undefined ? undefined : id + "-template";
    const errorId = invalid ? id + "-error" : undefined;
    const input = (
      <InlineInput
        id={id}
        aria-label={`${label} ${row.name}`}
        value={value}
        dirty={draft.isDirty(key, field)}
        aria-invalid={invalid ? "true" : "false"}
        data-format-error={formatError}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        inputMode={field === "nc" ? "numeric" : undefined}
        size={field === "nc" ? 3 : 12}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text/plain");
          if (!/[\t\r\n]/.test(text)) {
            return;
          }
          event.preventDefault();
          const cells = parseCells(text);
          const start = data.objects.findIndex((object) => object.id === entry.object?.id);
          setPaste({
            cells,
            start,
            column,
            version: data.device.version,
            targets: data.objects
              .slice(start, start + (cells.ok ? cells.value.length : 0))
              .map(({ id, version }) => ({ id, version })),
          });
        }}
        onChange={(event) => actions.onEdit(data, key, entry.row, field, event.target.value)}
      />
    );
    if (draft.isConflict(key, entry.row, field)) {
      return (
        <ConflictCell
          label={`${label} ${row.name}`}
          mine={value}
          theirs={entry.row[field]}
          onKeepMine={() => draft.keepMine(key, entry.row, field)}
          onTakeTheirs={() => draft.takeTheirs(key, field)}
          onResolved={() => actions.onResolveVersion(device.id, data.device.version)}
        />
      );
    }
    const hint =
      templateValue === undefined ? null : (
        <span id={hintId} className="il-field-hint app-template-value">
          Vorlage: {templateValue === null || templateValue === "" ? "leer" : String(templateValue)}
        </span>
      );
    const feedback = invalid ? (
      <span
        id={errorId}
        className={
          field === "nc"
            ? "il-field-error app-cell-error app-nc-error"
            : "il-field-error app-cell-error"
        }
      >
        {message}
      </span>
    ) : null;
    if (column !== "description") {
      return (
        <span
          className={column === "nc" ? "app-description-edit app-edit-nc" : "app-description-edit"}
        >
          {input}
          {hint}
          {feedback}
        </span>
      );
    }
    const saved = row.description.slice(
      0,
      Math.max(0, row.description.length - entry.object.textFix.length),
    );
    const current = readOverride(draft.value(key, entry.row, "objectText")) ?? deviceText;
    const prefix =
      draft.isDirty(key, "objectText") || draft.isDirty(deviceKey(device.id), "textIndividual")
        ? (descriptionPrefix(entry.object, current) ?? saved)
        : saved;
    return (
      <span className="app-description-edit app-edit-fix">
        <span className="il-td-meta app-description-prefix">{prefix}</span>
        {input}
        {hint}
        {feedback}
      </span>
    );
  };

  const selected = editing ? byKey.get(editing) : undefined;
  function showObject(key: string, field: string | undefined) {
    setFocusField({ field });
    setEditing(key);
  }
  // Bei einem allgemeinen Speicherfehler sind die geänderten Objekte einzeln erreichbar.
  const issueTargets =
    issue?.kind === "error" ? (issue.findings?.filter((f) => f.target.objectName) ?? []) : [];
  const links =
    !issue && conflictCount === 0
      ? []
      : data.objects.flatMap((object) => {
          const key = objectKey(device.id, object.id);
          const row = byKey.get(key)?.row;
          if (!row) {
            return [];
          }
          const conflict = OBJECT_FIELDS.find((field) => draft.isConflict(key, row, field));
          const finding = issueTargets.find(
            (entry) => entry.target.objectName === object.objectName,
          );
          const invalidNc = issue?.kind === "error" ? issue.invalidNc : undefined;
          const changed = draft.changes.get(key)?.fields.keys().next().value;
          if (
            !conflict &&
            !finding &&
            !(invalidNc ? invalidNc === key : issue && changed && issueTargets.length === 0)
          ) {
            return [];
          }
          const field =
            conflict ??
            (invalidNc
              ? "nc"
              : (findingField(finding?.target.field, draft.isDirty(key, "textFix")) ?? changed));
          return [
            <Button
              key={key}
              size="sm"
              onClick={() => {
                const cell = document.getElementById("object-" + key + "-" + field);
                if (cell) {
                  cell.focus();
                  cell
                    .closest(".app-description-edit")
                    ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
                  return;
                }
                showObject(key, field);
              }}
            >
              Prüfen · {addressOf(object)}
              {finding && (!finding.cell || !canEditObject(data.canEdit, object) || conflict)
                ? " · " + finding.message
                : ""}
            </Button>,
          ];
        });
  const outdated = data.update;
  return (
    <div
      className="app-device-body"
      tabIndex={-1}
      onFocus={(event) => {
        lastFocus.current = {
          field: event.target,
          cell: event.target.closest("td,.app-device-field"),
          body: event.currentTarget,
        };
        actions.onActive(device.id);
        if (
          holder === undefined &&
          event.target !== event.currentTarget &&
          !isOutsideDeviceEditing(event.target)
        ) {
          lock.handlers.onFocus(event);
        }
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          lastFocus.current = null;
        }
        if (holder === undefined) {
          lock.handlers.onBlur(event);
        }
      }}
      onInput={(event) => {
        if (holder === undefined && !isOutsideDeviceEditing(event.target)) {
          lock.handlers.onInput();
        }
      }}
      onKeyDown={(event) => {
        if (holder === undefined && !isOutsideDeviceEditing(event.target)) {
          lock.handlers.onKeyDown();
        }
      }}
      onPointerDown={(event) => {
        if (holder === undefined && !isOutsideDeviceEditing(event.target)) {
          lock.handlers.onPointerDown();
        }
      }}
    >
      <span
        className={holder ? "il-field-hint" : "il-visually-hidden"}
        role="status"
        tabIndex={-1}
        data-lock-status=""
        data-lock-holder={holder ? "true" : undefined}
      >
        {holder
          ? `${device.name} wird bearbeitet von ${holder.name}. Das Feldgerät ist bis dahin nur lesend.`
          : ""}
      </span>
      {activeConflicts(data, draft).map(({ key, row, label }) => (
        <ConflictCell
          key={key}
          label={label}
          mine={draft.value(key, row, "active") === "true" ? "eingeschaltet" : "ausgeschaltet"}
          theirs={row.active === "true" ? "eingeschaltet" : "ausgeschaltet"}
          onKeepMine={() => draft.keepMine(key, row, "active")}
          onTakeTheirs={() => draft.takeTheirs(key, "active")}
          onResolved={() => actions.onResolveVersion(device.id, data.device.version)}
        />
      ))}
      {conflictCount === 0 ? null : (
        <p className="il-field-error app-row-issue" role="alert">
          {`${conflictCount} ${conflictCount === 1 ? "Feld wurde" : "Felder wurden"} inzwischen von jemand anderem gespeichert. Bitte pro Feld wählen.`}
        </p>
      )}
      {issue?.kind === "missing" ? (
        <div role="alert" className="il-field-error app-row-issue">
          Ein bearbeitetes Objekt wurde inzwischen entfernt. Der Geräteentwurf wurde nicht
          gespeichert.
          <Button
            size="sm"
            disabled={!actions.onDiscardDevice}
            onClick={() => actions.onDiscardDevice?.(device.id)}
          >
            Geräteentwurf verwerfen
          </Button>
        </div>
      ) : null}
      {issue?.kind === "conflict" ? (
        <p className="il-field-error app-row-issue" role="alert">
          Das Feldgerät wurde inzwischen geändert. Ihre Änderungen sind noch da.
          <span className="app-row-actions">
            <Button
              size="sm"
              disabled={saving}
              onClick={() => actions.onResolveVersion(device.id, data.device.version)}
            >
              Meine Änderungen behalten
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!actions.onDiscardDevice}
              onClick={() => actions.onDiscardDevice?.(device.id)}
            >
              Verwerfen
            </Button>
          </span>
        </p>
      ) : null}
      {issue?.kind === "error" ? (
        <p
          className="il-field-error app-row-issue"
          role={hasCellFinding(issue) ? undefined : "alert"}
        >
          {issue.message}
        </p>
      ) : null}
      <div className="app-row-actions">
        {links}
        <Button size="sm" data-device-information="" onClick={() => onLabels(device.id)}>
          Beschriftungen anzeigen
        </Button>
        <DeviceSiteButton tenantId={tenantId} deviceId={device.id} name={device.name} />
      </div>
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
          Vorlage {device.templateLabel} v{outdated.latestVersion}:{" "}
          {outdated.changes
            .map((change) => `${change.address} ${changeLabel(change.kind)}`)
            .join(", ")}
          .
          {outdated.conflicts.length > 0
            ? ` Eigene Werte bleiben bei ${outdated.conflicts.map((conflict) => conflict.address).join(", ")}.`
            : ""}{" "}
          {data.canEdit.includes("structure") ? (
            <Button
              size="sm"
              variant="accent"
              disabled={saving}
              onClick={() => actions.onTemplateUpdate(data)}
            >
              Update übernehmen
            </Button>
          ) : null}
        </p>
      )}
      <DeviceFields
        focusTarget={focusTarget}
        saving={saving}
        onOpen={showObject}
        focusPlaceholder={focusPlaceholder}
        target={reviewTarget}
        detail={data}
        draft={draft}
        actions={actions}
      />
      {(focusId !== undefined && !byKey.has(focusId)) ||
      (reviewTarget?.objectName !== undefined && !focusId) ? (
        <p role="status" tabIndex={-1} ref={reviewTarget ? focusTarget : undefined}>
          {matches.length > 1
            ? "Der Objektname ist nicht eindeutig."
            : "Das gesuchte Objekt ist nicht mehr vorhanden."}
        </p>
      ) : null}
      {data.objects.some((object) => canEditObject(data.canEdit, object)) ? (
        <span className="il-field-hint">
          Mehrere Excel-Zellen ab dem gewünschten Eingabefeld einfügen und vor der Übernahme prüfen.
        </span>
      ) : null}
      {paste ? (
        <PasteDialog
          tenantId={tenantId}
          source={paste}
          detail={data}
          draft={draft}
          locked={holder !== undefined}
          editable={(object) => canEditObject(data.canEdit, object)}
          onApply={(cells) => actions.onPasteCells(data, cells)}
          onClose={() => setPaste(undefined)}
        />
      ) : null}
      {blockedOption && draft.changes.has(blockedOption) ? (
        <p className="il-field-error" role="alert">
          Vor dem Ausschalten von {byKey.get(blockedOption)?.object?.objectName} die Änderungen am
          Objekt speichern oder rückgängig machen.
        </p>
      ) : null}
      <div
        className="app-object-scroll"
        role="region"
        aria-label={"Objekte von " + device.name}
        tabIndex={0}
      >
        <ObjectTable
          rows={rows}
          renderFlags={(row, flags) => {
            const object = row.id === undefined ? undefined : byKey.get(row.id)?.object;
            return object ? (
              <ObjectFlagHelp object={object} templateValues={data.templateValues}>
                {flags}
              </ObjectFlagHelp>
            ) : undefined;
          }}
          renderDetail={(item) =>
            editing && item.id === editing && selected?.object ? (
              <ObjectFields
                detail={data}
                object={selected.object}
                row={selected.row}
                editable={canEditObject(data.canEdit, selected.object)}
                focus={focusField}
                onFocusReady={focusDetail}
                blocked={
                  holder
                    ? "Nur lesbar · " + holder.name + " bearbeitet das Feldgerät."
                    : phaseLocked
                      ? "Nur lesbar · Der Controller ist in dieser Phase gesperrt."
                      : item.optional && !item.active
                        ? "Nur lesbar · Option ausgeschaltet."
                        : undefined
                }
                draft={draft}
                onChange={(field, value) =>
                  actions.onEdit(data, editing, selected.row, field, value)
                }
                onResolved={() => actions.onResolveVersion(device.id, data.device.version)}
                onClose={() => {
                  setEditing(undefined);
                  document.getElementById("edit-" + editing)?.focus();
                }}
              />
            ) : null
          }
          renderNameAction={(item) => {
            const key = item.id;
            const entry = key ? byKey.get(key) : undefined;
            if (!entry?.object || !key) {
              return null;
            }
            const conflict = OBJECT_FIELDS.some((field) => draft.isConflict(key, entry.row, field));
            const changed = OBJECT_FIELDS.some((field) => draft.isDirty(key, field));
            const own =
              entry.object.overrides.length > 0 || entry.row.remark !== "" || entry.row.bmk !== "";
            const label = conflict
              ? "Konflikt lösen"
              : changed
                ? "Bearbeiten · geändert"
                : own
                  ? "Bearbeiten · eigene Werte"
                  : "Objekt bearbeiten";
            return (
              <Button
                size="sm"
                variant={conflict ? "danger" : changed ? "accent" : "secondary"}
                aria-label={label + " · Texte, GMS, Bemerkung und BMK " + item.name}
                className="app-edit-object"
                id={"edit-" + key}
                aria-expanded={editing === key}
                onClick={() => {
                  if (editing === key) {
                    setEditing(undefined);
                  } else {
                    showObject(key, undefined);
                  }
                }}
              >
                {label}
              </Button>
            );
          }}
          renderEdit={(row, column) => {
            const cell = renderEdit(row, column);
            if (focusId === undefined || row.id !== focusId || column !== focusColumn) {
              return cell;
            }
            return (
              <span
                ref={
                  focusPlaceholder ||
                  row.id === editing ||
                  (target && "objectId" in target && target.restored)
                    ? undefined
                    : focusTarget
                }
                className="app-object-target"
                tabIndex={-1}
              >
                {cell ??
                  (column === "description"
                    ? row.description
                    : column === "nc"
                      ? (row.nc ?? "–")
                      : (row.stateText ?? "–"))}
              </span>
            );
          }}
          onToggle={
            !saving && data.canEdit.includes("p-object")
              ? (row, active) => {
                  const entry = row.id === undefined ? undefined : byKey.get(row.id);
                  if (row.id !== undefined && entry !== undefined) {
                    if (!active && entry.object && draft.changes.has(row.id)) {
                      setBlockedOption(row.id);
                      return;
                    }
                    setBlockedOption(undefined);
                    actions.onEdit(data, row.id, entry.row, "active", active ? "true" : "false");
                  }
                }
              : undefined
          }
        />
      </div>
    </div>
  );
}

/** Text individuell, BMK und Platzhalterwerte im selben Entwurf wie die Objekte (FA-505, FA-508, FA-511). */
function DeviceFields({
  focusTarget,
  saving,
  onOpen,
  focusPlaceholder,
  target,
  detail,
  draft,
  actions,
}: {
  readonly focusTarget: (node: HTMLElement | null) => void;
  readonly onOpen: (key: string, field: string) => void;
  readonly saving: boolean;
  readonly focusPlaceholder: string | undefined;
  readonly target: ReviewTarget | undefined;
  readonly detail: DeviceDetailDto;
  readonly draft: ListDraft<DraftField>;
  readonly actions: DeviceActions;
}) {
  const placeholderPrefix = useId();
  const id = detail.device.id;
  const key = deviceKey(id);
  const row = deviceRowOf(detail);
  const structure = detail.canEdit.includes("structure");
  const execution = detail.canEdit.includes("execution-data");
  const byAddress = new Map(detail.objects.map((object) => [addressOf(object), object]));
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
    ...changedPlaceholders(id, draft.changes.keys()).filter(
      ({ address, field }) =>
        !open.has(address + ":" + field) &&
        detail.device.placeholderValues[address]?.[field] === undefined,
    ),
  ];
  const resolve = (entryKey: string, entryRow: DraftRow, field: DraftField, label: string) =>
    draft.isConflict(entryKey, entryRow, field) ? (
      <ConflictCell
        label={label}
        mine={draft.value(entryKey, entryRow, field)}
        theirs={entryRow[field]}
        onKeepMine={() => draft.keepMine(entryKey, entryRow, field)}
        onTakeTheirs={() => draft.takeTheirs(entryKey, field)}
        onResolved={() => actions.onResolveVersion(id, detail.device.version)}
      />
    ) : undefined;
  const hasRoom = isRoomOrZone(detail.device.systemPart);
  const focusField =
    target &&
    !target.objectName &&
    (target.field === "bmk" || (target.field === "roomNumber" && hasRoom))
      ? target.field
      : undefined;
  const text = (
    field: "textIndividual" | "roomNumber" | "bmk",
    label: string,
    editable: boolean,
  ) => (
    <label
      className="app-device-field"
      tabIndex={focusField === field ? -1 : undefined}
      ref={focusField === field ? focusTarget : undefined}
    >
      <span className="il-meta-label">{label}:</span>
      {resolve(key, row, field, label) ??
        (editable ? (
          <InlineInput
            value={draft.value(key, row, field)}
            dirty={draft.isDirty(key, field)}
            maxLength={field === "roomNumber" ? 40 : undefined}
            size={Math.max(draft.value(key, row, field).length, 10)}
            onChange={(event) => actions.onEdit(detail, key, row, field, event.target.value)}
          />
        ) : (
          <span className="il-meta-value">{row[field] === "" ? "–" : row[field]}</span>
        ))}
    </label>
  );
  return (
    <div
      className="app-device-fields"
      tabIndex={target && !target.objectName ? -1 : undefined}
      ref={target && !target.objectName && !focusField ? focusTarget : undefined}
    >
      {hasRoom ? text("roomNumber", "Raum-Nr.", structure) : null}
      {text("textIndividual", "Text individuell", structure)}
      {text("bmk", "Geräte-BMK", execution)}
      {placeholders.map(({ address, field }) => {
        const entryKey = placeholderKey(id, address, field);
        const entryRow = placeholderRowOf(detail, address, field);
        const pending = open.get(`${address}:${field}`);
        const object = byAddress.get(address);
        if (object) {
          const key = objectKey(id, object.id);
          const raw = draft.value(key, draftRowOf(object, false, detail), field);
          if (raw !== "" && !draft.isDirty(entryKey, "placeholder")) {
            return readOverride(raw)?.includes("???") ? (
              <Button key={entryKey} size="sm" onClick={() => onOpen(key, field)}>
                Bearbeiten · {address} {field === "remark" ? "Bemerkung" : "Alarm"} «???»
              </Button>
            ) : null;
          }
        }
        const value = draft.value(entryKey, entryRow, "placeholder");
        const template = detail.templateValues[address];
        const source = template?.[field === "remark" ? "remarkPattern" : "alarmPattern"];
        const pattern = typeof source === "string" ? source : pending?.text;
        const count = pattern ? countPlaceholders(pattern) : 0;
        const fieldId = placeholderPrefix + address + "-" + field;
        const helpId = fieldId + "-hint";
        const conflict = resolve(entryKey, entryRow, "placeholder", `${address} «???»`);
        const editable = execution && !conflict;
        return (
          <div key={entryKey} className="app-placeholder">
            <label
              className="app-device-field"
              htmlFor={editable ? fieldId : undefined}
              tabIndex={focusPlaceholder === address && target?.field === field ? -1 : undefined}
              ref={
                focusPlaceholder === address && target?.field === field ? focusTarget : undefined
              }
            >
              <span className="il-meta-label">
                {address} {field === "alarmDefinition" ? "Alarm" : "Bemerkung"} «???»:
              </span>
              {conflict ??
                (execution ? (
                  <InlineInput
                    id={fieldId}
                    name={fieldId}
                    aria-describedby={pattern ? helpId : undefined}
                    value={value}
                    dirty={draft.isDirty(entryKey, "placeholder")}
                    placeholder={count > 1 ? count + " Werte" : "1 Wert"}
                    size={Math.max(value.length, 10)}
                    onChange={(event) =>
                      actions.onEdit(detail, entryKey, entryRow, "placeholder", event.target.value)
                    }
                  />
                ) : (
                  <span className="il-meta-value">
                    {entryRow.placeholder === "" ? "offen" : entryRow.placeholder}
                  </span>
                ))}
            </label>
            {editable && pattern ? (
              <div className="app-note" id={helpId}>
                {count > 1 ? count + " Werte mit Strichpunkt (;) trennen. " : null}
                <span className="il-mono">{fillPlaceholders(pattern, value.split(";"))}</span>
              </div>
            ) : null}
          </div>
        );
      })}
      {structure ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={saving}
          onClick={() => actions.onAddObject(detail)}
        >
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

/** Felder im Entwurf, die inzwischen jemand anderes gespeichert hat (FA-708, T-15). */
function conflictsOf(detail: DeviceDetailDto, draft: ListDraft<DraftField>): ReadonlyArray<string> {
  const id = detail.device.id;
  const optionals = new Set(detail.optionals.map((optional) => optional.address));
  const found: Array<string> = [];
  for (const object of detail.objects) {
    const key = objectKey(id, object.id);
    const row = draftRowOf(object, optionals.has(addressOf(object)), detail);
    for (const field of ["textFix", "stateText", "nc", "active", ...OBJECT_FIELDS] as const) {
      if (draft.isConflict(key, row, field)) {
        found.push(`${key}:${field}`);
      }
    }
  }
  const own = deviceRowOf(detail);
  for (const field of ["textIndividual", "roomNumber", "bmk"] as const) {
    if (draft.isConflict(deviceKey(id), own, field)) {
      found.push(`device:${field}`);
    }
  }
  for (const { address, field } of changedPlaceholders(id, draft.changes.keys())) {
    if (
      draft.isConflict(
        placeholderKey(id, address, field),
        placeholderRowOf(detail, address, field),
        "placeholder",
      )
    ) {
      found.push(address + ":" + field);
    }
  }
  return found;
}

/** Konflikte am Schalter optionaler Objekte; die Tabelle zeigt nur den Schalter, die Wahl steht darüber. */
function activeConflicts(
  detail: DeviceDetailDto,
  draft: ListDraft<DraftField>,
): ReadonlyArray<{ readonly key: string; readonly row: DraftRow; readonly label: string }> {
  const optionals = new Set(detail.optionals.map((optional) => optional.address));
  return detail.objects.flatMap((object) => {
    const key = objectKey(detail.device.id, object.id);
    const row = draftRowOf(object, optionals.has(addressOf(object)), detail);
    return draft.isConflict(key, row, "active")
      ? [{ key, row, label: `Option ${addressOf(object)}` }]
      : [];
  });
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
