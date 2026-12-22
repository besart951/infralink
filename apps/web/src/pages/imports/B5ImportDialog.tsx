import { b5DifferenceRecord } from "@infralink/domain";
import { useTablePage } from "../../shell/use-table-page.tsx";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { catalogKey } from "../../api/catalog-queries.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { Button, Chip, Dialog, Field, Flag, MetaBar, Tag } from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";

type Side = "file" | "infralink";

/** Wahl im Abgleich, wie sie die Übernahme erwartet (ADR 0007). */
type Choices = {
  readonly default: Side;
  readonly confirmedRooms: Readonly<Record<string, string>>;
  readonly fields: Readonly<Record<string, Side>>;
  readonly versions: {
    readonly devices: Readonly<Record<string, number>>;
    readonly controllers: Readonly<Record<string, number>>;
  };
};

async function send(
  tenantId: string,
  projectId: string,
  file: File,
  apply: { readonly checksum: string; readonly choices: Choices } | undefined,
) {
  const form = new FormData();
  form.append("file", file);
  if (apply !== undefined) {
    form.append("choices", JSON.stringify(apply.choices));
  }
  // Multipart: der Client sendet das FormData unverändert, der Browser setzt die Grenze im Content-Type.
  const common = {
    body: { file: "" },
    bodySerializer: () => form,
  };
  return unwrap(
    apply === undefined
      ? await api.POST("/projects/{id}/imports/b5/preview", {
          ...common,
          params: { path: { id: projectId }, header: tenantHeader(tenantId) },
        })
      : await api.POST("/projects/{id}/imports/b5", {
          ...common,
          params: {
            path: { id: projectId },
            query: { checksum: apply.checksum },
            header: tenantHeader(tenantId),
          },
        }),
  );
}

type Report = Awaited<ReturnType<typeof send>>;
type DeviceStatus = Report["devices"][number]["status"];
type Difference = Report["devices"][number]["differences"][number];

/** Datensätze mit Version aus der Vorschau: die Übernahme meldet, was sich seither geändert hat. */
function versionsOf(report: Report): Choices["versions"] {
  return {
    devices: Object.fromEntries(
      // Gesperrte oder unklare Geräte fehlen: sie bleiben unverändert, auch wenn die Sperre bis zur Übernahme endet.
      report.devices.flatMap((entry) =>
        entry.version === null || entry.lockedBy !== null || entry.note !== null
          ? []
          : [[entry.name, entry.version]],
      ),
    ),
    controllers: Object.fromEntries(
      report.controllers.flatMap((entry) =>
        entry.version === null ? [] : [[entry.gaDevice, entry.version]],
      ),
    ),
  };
}

/** Wählbare Abweichungen; gesperrte Geräte gleicht der Import nicht ab (FA-706). */
function selectableKeys(report: Report): ReadonlyArray<string> {
  return [
    ...report.controllers.flatMap((entry) => entry.differences),
    ...report.devices
      .filter(
        (entry) => entry.status === "different" && entry.lockedBy === null && entry.note === null,
      )
      .flatMap((entry) => entry.differences),
  ].flatMap((difference) => (difference.selectable ? [difference.key] : []));
}

const STATUS_LABEL: Record<DeviceStatus, string> = {
  new: "neu",
  same: "gleich",
  different: "abweichend",
  "only-infralink": "nur in InfraLink",
};

const STRUCTURE_LABEL: Record<Report["structure"][number]["kind"], string> = {
  "building-group": "Gebäudegruppe",
  "iws-code": "IWS-Code",
  cabinet: "Schaltschrank",
  plant: "Anlage",
  controller: "Controller",
  mstp: "MS/TP-Gerät",
  room: "Raum/Zone",
};

const FIELD_LABEL: ReadonlyMap<string, string> = new Map([
  ["systemPartText", "Anlageteil (J)"],
  ["apparatusText", "Apparat (K)"],
  ["columnQ", "Bezeichnung (Q)"],
  ["description", "Description"],
  ["textFix", "Text-Fix"],
  ["textIndividual", "Text-Individuell"],
  ["stateText", "Zustandstext"],
  ["notificationClass", "Meldeklasse"],
  ["alarmDefinition", "Alarm/Definition"],
  ["gmsVisible", "GMS sichtbar"],
  ["refObject", "Ref.Obj."],
  ["hwPoints", "HW-Punkte"],
  ["unit", "Einheit"],
  ["remark", "Bemerkung"],
  ["bmk", "BMK"],
  ["size", "Grösse"],
  ["responsibility", "P/U"],
  ["object", "Objekt"],
  ["ipAddress", "IP-Adresse"],
  ["subnetMask", "Subnetz"],
  ["gateway", "Gateway"],
  ["vlan", "VLAN-ID"],
  ["location", "SPS-Einbauort (C7)"],
  ["deviceInstance", "Device Instance"],
]);

/**
 * B5-Import für ein Projekt (Pflichtenheft 6.2, ADR 0007): Datei wählen, Prüfbericht mit Abgleich ansehen, dann
 * übernehmen. Übernommen wird dieselbe Datei wie in der Vorschau (Prüfsumme). Bei Abweichungen gilt gesammelt
 * oder pro Feld die Datei oder InfraLink (Pflichtenheft 6.2).
 */
export function B5ImportDialog({
  tenantId,
  project,
  onClose,
}: {
  readonly tenantId: string;
  readonly project: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [file, setFile] = useState<File>();
  const [report, setReport] = useState<Report>();
  const roomPage = useTablePage(report?.roomProposals ?? [], "Raumvorschläge");
  const [nameDecision, setNameDecision] = useState<"skip" | "confirm">();
  const [confirmedRooms, setConfirmedRooms] = useState<Readonly<Record<string, string>>>({});
  const checkRef = useRef<HTMLButtonElement>(null);
  const [side, setSide] = useState<Side>("infralink");
  const [fields, setFields] = useState<Readonly<Record<string, Side>>>({});

  const run = useMutation({
    mutationFn: async ({
      selected,
      apply,
    }: {
      readonly selected: File;
      readonly apply?: { readonly checksum: string; readonly choices: Choices };
    }) => send(tenantId, project.id, selected, apply),
    onSuccess: async (result) => {
      setNameDecision(undefined);
      setConfirmedRooms({});
      roomPage.reset();
      setReport(result);
      if (result.applied === null) {
        setFields({});
      } else {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: structureKey(tenantId) }),
          queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) }),
        ]);
        notify(
          `B5 übernommen: ${result.applied.devices} Feldgeräte neu, ${result.applied.updated} abgeglichen`,
          "ok",
        );
      }
    },
    onError: (_, { apply }) => {
      if (apply) {
        // Die Datei bleibt gewählt. Eine veraltete Entscheidung gilt nicht für die neue Vorschau.
        setReport(undefined);
        setSide("infralink");
        setNameDecision(undefined);
        setFields({});
      }
    },
  });
  const error =
    run.isError && run.variables.selected === file
      ? (problemOf(run.error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.")
      : undefined;
  const applyError = error !== undefined && run.variables?.apply !== undefined;
  useEffect(() => {
    if (!error) {
      return;
    }
    const button = checkRef.current;
    if (applyError) {
      button?.focus();
    } else {
      button?.form?.querySelector("input")?.focus();
    }
  }, [error, applyError]);

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (file !== undefined) {
      setReport(undefined);
      run.mutate({ selected: file });
    }
  }

  // Unabhängig vom Gerätefilter und der gekürzten Tabelle alle Namensänderungen zeigen.
  const nameChanges =
    report?.devices.flatMap((device) =>
      device.status === "new" && device.note === null
        ? device.differences.filter((item) => item.field === "objectName")
        : [],
    ) ?? [];
  const applicable =
    report !== undefined &&
    run.variables?.selected === file &&
    report.applied === null &&
    report.blockers.length === 0;
  return (
    <Dialog
      open
      wide
      title={`B5-Import «${project.name}»`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Schliessen</Button>
          {applicable && file !== undefined ? (
            <Button
              variant="primary"
              disabled={run.isPending || (nameChanges.length > 0 && nameDecision === undefined)}
              onClick={() =>
                run.mutate({
                  selected: file,
                  apply: {
                    checksum: report.checksum,
                    choices: {
                      default: side,
                      confirmedRooms,
                      fields:
                        nameDecision === "confirm"
                          ? {
                              ...fields,
                              ...Object.fromEntries(
                                nameChanges.map((item) => [item.key, "infralink" as const]),
                              ),
                            }
                          : fields,
                      versions: versionsOf(report),
                    },
                  },
                })
              }
            >
              Übernehmen
            </Button>
          ) : null}
        </>
      }
    >
      <form className="app-form" onSubmit={preview}>
        <Field
          label="B5-Datei"
          type="file"
          accept=".xlsx,.xlsm"
          hint="Blätter «Projekt Controller …». Zuerst erscheint der Prüfbericht; übernommen wird erst danach."
          error={applyError ? undefined : error}
          onChange={(event) => {
            const input = event.target;
            setFile("files" in input ? (input.files?.[0] ?? undefined) : undefined);
            setSide("infralink");
            setFields({});
            setReport(undefined);
          }}
        />
        <div className="app-actions">
          <Button
            ref={checkRef}
            type="submit"
            variant={applicable ? "secondary" : "primary"}
            disabled={file === undefined || run.isPending}
          >
            Prüfen
          </Button>
        </div>
        {applyError ? (
          <p className="il-field-error app-form-alert" role="alert">
            {error}
          </p>
        ) : null}
        {run.isPending ? <progress aria-label="Datei wird verarbeitet" /> : null}
      </form>
      {applicable && nameChanges.length > 0 ? (
        <fieldset className="app-merge" disabled={run.isPending}>
          <legend>Abweichende Objektnamen ({nameChanges.length})</legend>
          <p>
            Bei unklarer Zuordnung können Sie die betroffenen Geräte auslassen und die Namen mit MTE
            klären.
          </p>
          <ul className="app-plain-list">
            {nameChanges.map((change, index) => (
              <li key={`${change.key}-${index}`}>
                Datei <code>{change.file}</code> → Ziel <code>{change.infralink}</code>
              </li>
            ))}
          </ul>
          <label className="app-merge-option">
            <input
              type="radio"
              name="b5-names"
              checked={nameDecision === "skip"}
              onChange={() => setNameDecision("skip")}
            />
            Betroffene Feldgeräte auslassen und im Bericht anzeigen
          </label>
          <label className="app-merge-option">
            <input
              type="radio"
              name="b5-names"
              checked={nameDecision === "confirm"}
              onChange={() => setNameDecision("confirm")}
            />
            Ich habe die Zuordnungen geprüft und möchte die Zielnamen übernehmen.
          </label>
        </fieldset>
      ) : null}
      {applicable && report.roomProposals.length > 0 ? (
        <fieldset className="app-merge app-room-proposals" disabled={run.isPending}>
          <legend>Raumnummern für neue Räume und Zonen</legend>
          <p className="il-field-hint">
            Nur angekreuzte Nummern werden übernommen. Offene Nummern können Sie später bei der
            Anlage prüfen. Die Gerätetexte bleiben erhalten.
          </p>
          <details>
            <summary>
              Vorschläge prüfen · {Object.keys(confirmedRooms).length} von{" "}
              {report.roomProposals.length} bestätigt
            </summary>
            {roomPage.navigation}
            <TableScroll label="Raumnummern aus Spalte R">
              <table className="il-table app-table app-b5-devices">
                <thead>
                  <tr>
                    <th scope="col">Anlage / Kürzel</th>
                    <th scope="col">Raum-Nr.</th>
                    <th scope="col">Gerätetexte aus Spalte R</th>
                  </tr>
                </thead>
                <tbody>
                  {roomPage.items.map(({ key, number, texts, devices }) => (
                    <tr key={key}>
                      <th scope="row" className="il-mono">
                        {key}
                      </th>
                      <td data-label="Raum-Nr.">
                        {number === null ? (
                          <Tag>Offen</Tag>
                        ) : (
                          <label className="app-merge-option">
                            <input
                              type="checkbox"
                              aria-label={`${key} · ${number} bestätigen`}
                              checked={confirmedRooms[key] === number}
                              onChange={(event) => {
                                const selected = event.target.checked;
                                setConfirmedRooms((current) => {
                                  const updated = { ...current };
                                  if (selected) {
                                    updated[key] = number;
                                  } else {
                                    delete updated[key];
                                  }
                                  return updated;
                                });
                              }}
                            />
                            {number}
                          </label>
                        )}
                      </td>
                      <td data-label="Spalte R">
                        {texts.length === 0 ? (
                          "Kein Text"
                        ) : texts.length === 1 ? (
                          texts[0]
                        ) : (
                          <details>
                            <summary>
                              {texts.length} Texte · {devices} Feldgeräte
                            </summary>
                            <ul className="app-plain-list">
                              {texts.map((text) => (
                                <li key={text}>{text}</li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </details>
        </fieldset>
      ) : null}
      {report === undefined ? null : (
        <B5Report
          key={report.checksum}
          report={report}
          merge={{
            side,
            fields,
            editable: applicable,
            onSide: (next) => {
              setSide(next);
              setFields({});
            },
            onField: (key, next) => setFields((current) => ({ ...current, [key]: next })),
          }}
        />
      )}
    </Dialog>
  );
}

function count<T>(items: ReadonlyArray<T>, test: (item: T) => boolean): number {
  return items.filter(test).length;
}

type Merge = {
  readonly side: Side;
  readonly fields: Readonly<Record<string, Side>>;
  readonly editable: boolean;
  readonly onSide: (side: Side) => void;
  readonly onField: (key: string, side: Side) => void;
};

function B5Report({ report, merge }: { readonly report: Report; readonly merge: Merge }) {
  const [filter, setFilter] = useState<DeviceStatus | "all">("all");
  const devices =
    filter === "all" ? report.devices : report.devices.filter((entry) => entry.status === filter);
  const devicePage = useTablePage(devices, "B5-Feldgeräte");
  const headerIssues = report.issues.filter((issue) => issue.row <= 11);
  const issuePage = useTablePage(
    [...headerIssues, ...report.issues.filter((issue) => issue.row > 11)],
    "B5-Befunde",
    20,
  );
  const errors = count(report.issues, (issue) => issue.severity === "error");
  const warnings = report.issues.length - errors;
  const blockers = [...new Set(report.blockers)];
  const blockerPage = useTablePage(blockers, "B5-Sperrgründe", 10);
  const blocked = blockers.length > 0;
  const findings = [
    ...(blocked ? ["Übernahme blockiert"] : []),
    ...(!blocked || errors > 0 ? [`${errors} Fehler`] : []),
    ...(!blocked || warnings > 0 ? [`${warnings} ${warnings === 1 ? "Hinweis" : "Hinweise"}`] : []),
  ];
  const { unknownRows, unknownDevices, missingPlant } = report.b4;
  const withoutBase = count(report.variants, (variant) => variant.newApparatus);
  return (
    <section className="app-report" aria-labelledby="b5-report-title">
      <h3 id="b5-report-title" className="app-section-title">
        {report.applied === null
          ? `Prüfbericht ${report.cabinet} (noch nicht übernommen)`
          : `Übernommen in ${report.cabinet}`}
      </h3>
      <MetaBar
        items={[
          { label: "Katalog", value: report.catalogVersion.label },
          {
            label: "Struktur neu",
            value: String(count(report.structure, (item) => !item.exists)),
          },
          {
            label: "Feldgeräte",
            value: `${count(report.devices, (entry) => entry.status === "new")} neu · ${count(report.devices, (entry) => entry.status === "different")} abweichend`,
          },
          { label: "Objekte", value: String(report.objectCount) },
          {
            label: "B4 unbekannt",
            value: `${unknownRows} ${unknownRows === 1 ? "Excel-Zeile" : "Excel-Zeilen"} · ${unknownDevices} ${unknownDevices === 1 ? "Feldgerät" : "Feldgeräte"}`,
            tone: unknownRows > 0 ? "accent" : "ok",
          },
          {
            label: "Ohne Anlagecode",
            value: String(missingPlant),
            tone: missingPlant > 0 ? "bad" : "ok",
          },
          {
            label: "Varianten",
            value: `${count(report.variants, (variant) => !variant.exists)} neu · ${withoutBase} ohne Basisvorlage`,
          },
          {
            label: "Befunde",
            value: findings.join(" · "),
            tone: blocked || errors > 0 ? "bad" : warnings > 0 ? "accent" : "ok",
          },
        ]}
      />
      {blocked ? (
        <div className="il-field-error">
          <p role="alert">
            Übernahme nicht möglich. {blockers.length}{" "}
            {blockers.length === 1 ? "Sperrgrund" : "Sperrgründe"}
          </p>
          {blockerPage.navigation}
          <ul>
            {blockerPage.items.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.applied === null ? null : (
        <p role="status">
          {report.applied.devices} Feldgeräte, {report.applied.objects} Objekte,{" "}
          {report.applied.variants} Varianten und {report.applied.structure} Strukturelemente
          angelegt, {report.applied.updated} vorhandene Datensätze abgeglichen.
          {report.applied.skipped.length === 0
            ? ""
            : ` ${report.applied.skipped.length} nicht übernommen (siehe unten).`}
        </p>
      )}

      {report.issues.length === 0 ? null : (
        <details open={headerIssues.some((issue) => issue.severity === "warning")}>
          <summary>
            Befunde ({errors} Fehler, {warnings} {warnings === 1 ? "Hinweis" : "Hinweise"})
          </summary>
          {issuePage.navigation}
          <TableScroll label="Befunde">
            <table className="il-table app-table">
              <thead>
                <tr>
                  <th scope="col">Blatt</th>
                  <th scope="col">Zeile</th>
                  <th scope="col">Art</th>
                  <th scope="col">Meldung</th>
                </tr>
              </thead>
              <tbody>
                {issuePage.items.map((issue, index) => (
                  <tr key={`${issue.sheet}-${issue.row}-${index}`}>
                    <td>{issue.sheet}</td>
                    <td className="il-mono">{issue.row}</td>
                    <td>
                      <Tag>{issue.severity === "error" ? "Fehler" : "Hinweis"}</Tag>
                    </td>
                    <td>{issue.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </details>
      )}

      <MergeChoice report={report} merge={merge} />

      {report.controllers.every((entry) => entry.differences.length === 0) ? null : (
        <details open>
          <summary>
            Controller ({count(report.controllers, (entry) => entry.differences.length > 0)}{" "}
            abweichend)
          </summary>
          <ul className="app-plain-list">
            {report.controllers
              .filter((entry) => entry.differences.length > 0)
              .flatMap((entry) => entry.differences)
              .map((difference) => (
                <DifferenceItem
                  key={difference.key}
                  controller
                  difference={difference}
                  merge={merge}
                  blocked={undefined}
                />
              ))}
          </ul>
        </details>
      )}

      <details>
        <summary>Struktur ({report.structure.length})</summary>
        <ul className="app-plain-list">
          {report.structure.map((item) => (
            <li key={`${item.kind}-${item.label}`}>
              {STRUCTURE_LABEL[item.kind]} <span className="il-mono">{item.label}</span>{" "}
              <Tag>{item.exists ? "vorhanden" : "neu"}</Tag>
            </li>
          ))}
        </ul>
      </details>

      {report.variants.length === 0 ? null : (
        <details>
          <summary>Varianten als Projektvorlagen ({report.variants.length})</summary>
          <TableScroll label="Varianten">
            <table className="il-table app-table">
              <thead>
                <tr>
                  <th scope="col">Vorlage</th>
                  <th scope="col">Geräte</th>
                  <th scope="col">Objekte</th>
                  <th scope="col">Stand</th>
                </tr>
              </thead>
              <tbody>
                {report.variants.map((variant, index) => (
                  <tr key={`${variant.label}-${index}`}>
                    <td className="il-mono app-nowrap">{variant.label}</td>
                    <td>{variant.deviceCount}</td>
                    <td>{variant.objectCount}</td>
                    <td>
                      {variant.newApparatus ? (
                        <Flag kind="deviation">
                          {variant.exists
                            ? "vorhanden, ohne Basisvorlage"
                            : "neuer Apparat, B4-Antrag"}
                        </Flag>
                      ) : (
                        <Tag>{variant.exists ? "vorhanden" : "neu"}</Tag>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </details>
      )}

      <details open>
        <summary>Feldgeräte ({report.devices.length})</summary>
        <div
          className="app-actions app-device-filters"
          role="group"
          aria-label="Feldgeräte filtern"
        >
          {(["all", "new", "different", "same", "only-infralink"] as const).map((status) => (
            <Chip
              key={status}
              active={filter === status}
              onClick={() => {
                setFilter(status);
                devicePage.reset();
              }}
            >
              {status === "all" ? "Alle" : STATUS_LABEL[status]} (
              {status === "all"
                ? report.devices.length
                : count(report.devices, (entry) => entry.status === status)}
              )
            </Chip>
          ))}
        </div>
        {devicePage.navigation}
        <TableScroll label="Feldgeräte">
          <table className="il-table app-table app-b5-devices">
            <thead>
              <tr>
                <th scope="col">Feldgerät</th>
                <th scope="col">GA-Gerät</th>
                <th scope="col">Vorlage</th>
                <th scope="col">Stand</th>
                <th scope="col">Abweichungen</th>
              </tr>
            </thead>
            <tbody>
              {devicePage.items.map((entry, index) => (
                // Die Datei kann einen Namen doppelt enthalten (PR-01).
                <tr key={`${entry.name}-${index}`}>
                  <th scope="row" className="il-mono">
                    {entry.name}
                  </th>
                  <td data-label="GA-Gerät" className="il-mono">
                    {entry.gaDevice}
                  </td>
                  <td data-label="Vorlage" className="il-mono">
                    {entry.template}
                  </td>
                  <td data-label="Stand">
                    <Tag>{STATUS_LABEL[entry.status]}</Tag>
                    {entry.note === null ? null : <Flag kind="deviation">{entry.note}</Flag>}
                    {entry.lockedBy === null ? null : (
                      <Flag kind="deviation">wird bearbeitet von {entry.lockedBy}</Flag>
                    )}
                  </td>
                  <td data-label="Abweichungen">
                    {entry.differences.length === 0 ? null : (
                      <details>
                        <summary>
                          {entry.differences.length === 1
                            ? "1 Feld"
                            : `${entry.differences.length} Felder`}
                        </summary>
                        <ul className="app-plain-list">
                          {entry.differences.map((difference, index) => (
                            <DifferenceItem
                              key={`${difference.key}-${index}`}
                              difference={difference}
                              merge={merge}
                              blocked={
                                entry.lockedBy === null
                                  ? (entry.note ?? undefined)
                                  : `wird bearbeitet von ${entry.lockedBy}`
                              }
                            />
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      </details>

      {report.applied === null || report.applied.skipped.length === 0 ? null : (
        <details open>
          <summary>Nicht übernommen ({report.applied.skipped.length})</summary>
          <ul className="app-plain-list">
            {report.applied.skipped.map((entry, index) => (
              <li key={`${entry.name}-${index}`}>
                <span className="il-mono">{entry.name}</span>: {entry.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Grundwahl für alle Abweichungen; einzelne Felder lassen sich darunter umstellen (6.2, ADR 0007). */
function MergeChoice({ report, merge }: { readonly report: Report; readonly merge: Merge }) {
  const name = useId();
  const keys = selectableKeys(report);
  if (keys.length === 0) {
    return null;
  }
  const fromFile = count(keys, (key) => (merge.fields[key] ?? merge.side) === "file");
  return (
    <fieldset className="app-merge" disabled={!merge.editable}>
      <legend>Bei Abweichungen gilt</legend>
      <div className="app-merge-options">
        {(
          [
            ["infralink", "InfraLink behalten"],
            ["file", "Datei übernehmen"],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="app-merge-option">
            <input
              type="radio"
              name={name}
              value={value}
              checked={merge.side === value}
              onChange={() => merge.onSide(value)}
            />
            {label}
          </label>
        ))}
      </div>
      <p className="il-field-hint" aria-live="polite">
        {fromFile} von {keys.length} Feldern aus der Datei. Die Grundwahl gilt für alle Felder, auch
        für ausgeblendete; einzelne Felder unten umstellen. Ein Wechsel der Grundwahl setzt die
        Einzelwahl zurück. Gesperrte, unklare und seither geänderte Datensätze bleiben unverändert.
      </p>
    </fieldset>
  );
}

function shown(value: string): string {
  return value === "" ? "leer" : `«${value}»`;
}

function notSelectable(difference: Difference, blocked: string | undefined): string {
  if (blocked !== undefined) {
    return `nicht abgeglichen: ${blocked}`;
  }
  switch (difference.field) {
    case "object":
      return "bleibt in InfraLink";
    case "description":
      return "folgt aus den Texten";
    default:
      return "in der Datei leer";
  }
}

/** Eine Abweichung: wählbar mit Datei oder InfraLink, sonst nur angezeigt mit Grund. */
function DifferenceItem({
  controller,
  difference,
  merge,
  blocked,
}: {
  readonly controller?: boolean;
  readonly difference: Difference;
  readonly merge: Merge;
  /** Gesperrtes oder unklares Gerät: keine Wahl, InfraLink bleibt. */
  readonly blocked: string | undefined;
}) {
  const name = useId();
  if (difference.field === "objectName" || difference.field === "deviceName") {
    return (
      <li>
        {difference.field === "deviceName" ? "Gerätename" : "Objektname"} aus Datei{" "}
        <code>{difference.file}</code> · InfraLink <code>{difference.infralink}</code>
        {blocked === undefined ? null : ` (${blocked})`}
      </li>
    );
  }
  const record = b5DifferenceRecord(difference.key);
  const field =
    controller && difference.field === "description"
      ? "SPS-Beschreibung"
      : (FIELD_LABEL.get(difference.field) ?? difference.field);
  if (!difference.selectable || blocked !== undefined) {
    return (
      <li>
        <span className="il-mono">{record}</span> {field}: Datei {shown(difference.file)}, InfraLink{" "}
        {shown(difference.infralink)}{" "}
        <span className="il-field-hint">
          ({controller ? "in der Datei leer" : notSelectable(difference, blocked)})
        </span>
      </li>
    );
  }
  const chosen = merge.fields[difference.key] ?? merge.side;
  const isObject = difference.field === "object";
  return (
    <li>
      <fieldset className="app-choice" disabled={!merge.editable}>
        <legend>
          <span className="il-mono">{record}</span> {field}
        </legend>
        <label className="app-merge-option">
          <input
            type="radio"
            name={name}
            checked={chosen === "file"}
            onChange={() => merge.onField(difference.key, "file")}
          />
          Datei {isObject ? "(Objekt hinzufügen)" : shown(difference.file)}
        </label>
        <label className="app-merge-option">
          <input
            type="radio"
            name={name}
            checked={chosen === "infralink"}
            onChange={() => merge.onField(difference.key, "infralink")}
          />
          InfraLink {isObject ? "(ohne Objekt)" : shown(difference.infralink)}
        </label>
      </fieldset>
    </li>
  );
}
