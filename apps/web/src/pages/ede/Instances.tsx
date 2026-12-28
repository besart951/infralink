import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { INSTANCE_ORIGINS, isOneOf } from "@infralink/domain";
import type { InstanceChoice, InstanceOrigin } from "@infralink/domain";
import {
  applyInstances,
  instanceHistoryQuery,
  instancesQuery,
  previewInstances,
} from "../../api/instance-queries.ts";
import type { InstanceScope, InstanceSource } from "../../api/instance-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { structureKey } from "../../api/structure-queries.ts";
import { reviewKey } from "../../api/review-queries.ts";
import { Button, Dialog, Field } from "../../design-system/index.ts";
import { useTablePage } from "../../shell/use-table-page.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";
import { InstanceRows } from "./InstanceRows.tsx";
import "./ede.css";

const originNames = { sps: "SPS", engineering: "Engineering" } satisfies Record<
  InstanceOrigin,
  string
>;
function failure(error: unknown) {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

export function Instances(scope: InstanceScope) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Instanzen abgleichen"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Instanzen
      </Button>
      {open ? <InstanceDialog scope={scope} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function InstanceDialog({
  scope,
  onClose,
}: {
  readonly scope: InstanceScope;
  readonly onClose: () => void;
}) {
  const { data, isPending, isError, error, refetch } = useQuery(instancesQuery(scope));
  const [entry, setEntry] = useState<number>();
  const [busy, setBusy] = useState(false);
  const log = useTablePage(data?.history ?? [], "Weitere Übernahmen", 10);
  return (
    <Dialog
      wide
      open
      title="Instanzen abgleichen"
      onRequestClose={() => {
        if (!busy) {
          onClose();
        }
      }}
    >
      <div className="app-form app-ede">
        {isPending ? <progress aria-label="Instanzen werden geladen" /> : null}
        {isError ? (
          <div role="alert">
            {failure(error)} <Button onClick={() => void refetch()}>Neu laden</Button>
          </div>
        ) : null}
        {data && !isError ? (
          <>
            <div className="app-list-toolbar">
              <strong>
                {data.controller} · Device Instance {data.deviceInstance}
              </strong>
              <span>
                {data.confirmed.toLocaleString("de-CH")} von {data.total.toLocaleString("de-CH")}{" "}
                bestätigt
              </span>
            </div>
            {data.canPreview ? (
              <SourceForm
                key={String(data.canEdit)}
                canEdit={data.canEdit}
                scope={scope}
                setBusy={setBusy}
              />
            ) : (
              <p>Nur Lesen · Rolle oder SPS-Status erlaubt keine Übernahme.</p>
            )}
            <details>
              <summary>Übernahmen ({data.history.length.toLocaleString("de-CH")})</summary>
              {data.history.length === 0 ? <p>Keine programmierten Instanzen übernommen.</p> : null}
              {log.items.map((item) => (
                <div key={item.version} className="app-list-toolbar">
                  <span>
                    Nr. {item.version} · {originNames[item.kind]} · {item.revision} ·{" "}
                    {item.count.toLocaleString("de-CH")}{" "}
                    {item.count === 1 ? "Zuordnung" : "Zuordnungen"}
                  </span>
                  <Button
                    size="sm"
                    aria-expanded={entry === item.version}
                    onClick={() => setEntry(entry === item.version ? undefined : item.version)}
                  >
                    Übernahme {item.version} {entry === item.version ? "schliessen" : "anzeigen"}
                  </Button>
                </div>
              ))}
              {log.navigation}
              {entry === undefined ? null : <Receipt key={entry} scope={scope} version={entry} />}
            </details>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}

function SourceForm({
  canEdit,
  scope,
  setBusy,
}: {
  readonly scope: InstanceScope;
  readonly canEdit: boolean;
  readonly setBusy: (value: boolean) => void;
}) {
  const client = useQueryClient();
  const [file, setFile] = useState<File>();
  const [kind, setKind] = useState<InstanceSource["kind"]>("sps");
  const [revision, setRevision] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState("");
  const source: InstanceSource | undefined =
    file && confirmed && revision.trim()
      ? { file, kind, revision: revision.trim(), confirmed: true }
      : undefined;
  const preview = useMutation({
    gcTime: 0,
    mutationFn: (input: InstanceSource) => previewInstances(scope, input),
  });
  const apply = useMutation({
    gcTime: 0,
    mutationFn: ({
      input,
      fingerprint,
      choice,
    }: {
      input: InstanceSource;
      fingerprint: string;
      choice: InstanceChoice;
    }) => applyInstances(scope, input, fingerprint, choice),
    onMutate: () => {
      setBusy(true);
      setSaved("");
    },
    onSuccess: async (result, { input }) => {
      setSaved(
        "Übernahme " +
          result.version +
          " gespeichert · " +
          result.count.toLocaleString("de-CH") +
          " bestätigt.",
      );
      preview.reset();
      await Promise.all([
        client.invalidateQueries({ queryKey: structureKey(scope.tenantId) }),
        client.invalidateQueries({ queryKey: reviewKey(scope.tenantId, scope.controllerId) }),
      ]);
      preview.mutate(input);
    },
    onError: (error) => {
      if (problemOf(error)?.code === "VERSION_CONFLICT") {
        preview.reset();
      }
    },
    onSettled: () => setBusy(false),
  });
  function reset() {
    setConfirmed(false);
    setSaved("");
    preview.reset();
    apply.reset();
  }
  const busy = preview.isPending || apply.isPending;
  return (
    <>
      {canEdit ? null : (
        <p>Nur Vorschau · Zum Übernehmen sind Rechte für Ausführungsdaten erforderlich.</p>
      )}
      <fieldset className="app-fieldset" disabled={busy}>
        <legend>Programmierten Stand prüfen</legend>
        <div className="app-form-row">
          <Field
            label="Quelle"
            options={INSTANCE_ORIGINS.map((value) => ({ value, label: originNames[value] }))}
            value={kind}
            onChange={(e) => {
              reset();
              const value = e.currentTarget.value;
              if (isOneOf(INSTANCE_ORIGINS, value)) {
                setKind(value);
              }
            }}
          />
          <Field
            label="Quellstand"
            required
            value={revision}
            maxLength={160}
            placeholder="Revision oder Datum"
            onChange={(e) => {
              reset();
              setRevision(e.currentTarget.value);
            }}
          />
        </div>
        <Field
          label="JSON-Auszug"
          type="file"
          required
          accept=".json,application/json"
          hint="UTF-8, bis 16 MB. Die Datei bleibt nur für den Abgleich verfügbar."
          onChange={(e) => {
            reset();
            setFile("files" in e.currentTarget ? e.currentTarget.files?.[0] : undefined);
          }}
        />
        <details>
          <summary>Dateiformat und Beispiel</summary>
          <p>
            Vollständige Namen, BACnet-Typ und programmierte Nummer je Objekt angeben. Einheit und
            Zustandstexte sind für diesen Schritt optional. Die B5 bleibt für die Namen führend.
          </p>
          <code>
            {
              '{"controller":"AAA","deviceInstance":76,"objects":[{"objectName":"B015_228_2111_AAA_R03Tem01_AI01","type":"AI","instanceNumber":27}]}'
            }
          </code>
        </details>
        <div className="app-list-toolbar">
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => {
                reset();
                setConfirmed(e.currentTarget.checked);
              }}
            />{" "}
            Programmierte Instanzen bestätigt
          </label>
          <Button
            variant={preview.data ? "secondary" : "primary"}
            disabled={!source}
            onClick={() => {
              if (source) {
                apply.reset();
                setSaved("");
                preview.mutate(source);
              }
            }}
          >
            {preview.isPending ? "Vorschau läuft …" : "Vorschau erstellen"}
          </Button>
        </div>
      </fieldset>
      <div role="status">{apply.isPending ? "Übernahme läuft …" : saved}</div>
      <div className="app-form-alert" role="alert">
        {preview.error ? failure(preview.error) : apply.error ? failure(apply.error) : ""}
      </div>
      {source && preview.data ? (
        <InstanceRows
          canEdit={canEdit}
          key={preview.data.fingerprint}
          preview={preview.data}
          busy={busy}
          onApply={(choice) => {
            if (canEdit && !busy && preview.data) {
              apply.mutate({ choice, input: source, fingerprint: preview.data.fingerprint });
            }
          }}
        />
      ) : null}
    </>
  );
}

function Receipt({ scope, version }: { readonly scope: InstanceScope; readonly version: number }) {
  const { data, isPending, error } = useQuery(instanceHistoryQuery(scope, version));
  const page = useTablePage(data?.assignments ?? [], "Übernommene Nummern");
  if (isPending) {
    return <progress aria-label="Übernahme wird geladen" />;
  }
  if (!data) {
    return <div role="alert">{failure(error)}</div>;
  }
  return (
    <div className="app-form">
      <strong>
        Übernahme {version} · {data.revision} · Device Instance {data.deviceInstance}
      </strong>
      <span>
        {data.author} · {new Date(data.createdAt).toLocaleString("de-CH")}
      </span>
      <code>SHA-256 · {data.checksum}</code>
      <TableScroll label="Bestätigte Instanzen">
        <table className="il-table app-ede-rows">
          <thead>
            <tr>
              <th scope="col">Zeile</th>
              <th scope="col">Quelle und Ziel</th>
              <th scope="col">Bisher</th>
              <th scope="col">Bestätigt</th>
              <th scope="col">Begründung</th>
            </tr>
          </thead>
          <tbody>
            {page.items.map((a) => (
              <tr key={a.position}>
                <th scope="row" data-label="Zeile">
                  {a.position}
                </th>
                <td data-label="Quelle und Ziel">
                  {a.sourceName}
                  {a.targetName !== a.sourceName ? <div>→ {a.targetName}</div> : null}
                </td>
                <td data-label="Bisher">{a.previous ?? "–"}</td>
                <td data-label="Bestätigt">
                  {a.type} {a.instanceNumber}
                </td>
                <td data-label="Begründung">{a.reason ?? "Eindeutiger Treffer"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      {page.navigation}
    </div>
  );
}
