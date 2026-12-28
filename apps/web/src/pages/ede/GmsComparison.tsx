import { GMS_PAGE_SIZE as size, isEvidenceReference, COMPARISON_MODES } from "@infralink/domain";
import type { ComparisonMode } from "@infralink/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useId, useState } from "react";
import { checkGms, comparisons, recordGms } from "../../api/gms-queries.ts";
import type { GmsPreview } from "../../api/gms-queries.ts";
import type { InstanceScope } from "../../api/instance-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Field } from "../../design-system/index.ts";
import { TableScroll } from "../../shell/TableScroll.tsx";

type Props = { readonly scope: InstanceScope; readonly version: number };
type Difference = GmsPreview["differences"][number];
type Change = Difference["changes"][number];

const kind = {
  local: "Lokale Probe",
  integrator: "Nachweis des Integrators",
} satisfies Record<ComparisonMode, string>;
const labels = {
  missing: "Objekt fehlt",
  extra: "Zusätzliches Objekt",
  name: "Object Name",
  unit: "Einheitencode",
  states: "Zustandsreihenfolge",
} satisfies Record<Change["field"], string>;
const number = (value: number) => value.toLocaleString("de-CH");
const failed = (error: unknown) =>
  problemOf(error)?.message ?? "Der Vergleich konnte nicht geladen werden. Bitte erneut versuchen.";

function Result({ summary }: { readonly summary: GmsPreview["summary"] }) {
  const { missing, extra, names, units, stateTexts, actual, expected } = summary;
  const total = missing + extra + names + units + stateTexts;
  return (
    <div>
      <strong>
        {summary.ok
          ? "Keine Abweichungen"
          : number(total) + (total === 1 ? " Abweichung" : " Abweichungen")}
      </strong>
      {" · "}Soll {number(expected)} · Ist {number(actual)} Objekte
      {summary.ok ? null : (
        <p>
          {number(missing)} fehlend · {number(extra)} zusätzlich · {number(names)}{" "}
          {names === 1 ? "Name" : "Namen"} · {number(units)} {units === 1 ? "Einheit" : "Einheiten"}{" "}
          · {number(stateTexts)} {stateTexts === 1 ? "Zustandsliste" : "Zustandslisten"}
        </p>
      )}
    </div>
  );
}
function Hashes({ data }: { readonly data: Pick<GmsPreview, "checksum" | "extractChecksum"> }) {
  return (
    <details>
      <summary>Prüfsummen (SHA-256)</summary>
      <p>
        Lieferung · <code>{data.checksum}</code>
      </p>
      <p>
        GMS-Auszug · <code>{data.extractChecksum}</code>
      </p>
    </details>
  );
}
function Identifier({ value }: { readonly value: string }) {
  // Umbrechen zwischen Anlagenkennung, Feldgerät und Objekt, ohne den kopierten Namen zu ändern.
  return (
    <code>
      {value.split("_").map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <>
              {"_"}
              <wbr />
            </>
          ) : null}
          {part}
        </Fragment>
      ))}
    </code>
  );
}

function Sample({
  value,
  side,
}: {
  readonly value: Change["actual"];
  readonly side: "Soll" | "Ist";
}) {
  const [offset, setOffset] = useState(0);
  if (!Array.isArray(value)) {
    return typeof value === "string" ? <Identifier value={value} /> : <code>{value ?? "–"}</code>;
  }
  if (!value.length) {
    return "Keine Zustände";
  }
  return (
    <>
      <ol start={offset + 1} className="app-ede-states">
        {value.slice(offset, offset + size).map((item, index) => (
          <li key={offset + index}>
            <code>{item || "⟨leer⟩"}</code>
          </li>
        ))}
      </ol>
      {value.length > size ? (
        <div className="app-pager">
          <Button
            size="sm"
            aria-label={"Vorherige Zustände im " + side}
            disabled={offset === 0}
            onClick={() => setOffset(offset - size)}
          >
            Zurück
          </Button>
          <span role="status">
            {number(offset + 1)}–{number(Math.min(offset + size, value.length))} von{" "}
            {number(value.length)}
          </span>
          <Button
            size="sm"
            aria-label={"Weitere Zustände im " + side}
            disabled={offset + size >= value.length}
            onClick={() => setOffset(offset + size)}
          >
            Weiter
          </Button>
        </div>
      ) : null}
    </>
  );
}

function Differences({
  preview,
  disabled,
  onPage,
}: {
  readonly preview: GmsPreview;
  readonly disabled: boolean;
  readonly onPage: (offset: number) => void;
}) {
  const { differences: rows, offset, total } = preview;
  if (!rows.length) {
    return null;
  }
  return (
    <>
      <TableScroll key={offset} label="Abweichungen zwischen Lieferung und GMS">
        <table className="il-table app-ede-rows app-gms-rows">
          <thead>
            <tr>
              <th scope="col">Instanz</th>
              <th scope="col">Objekt und Position</th>
              <th scope="col">Abweichung</th>
              <th scope="col">Soll · Lieferung</th>
              <th scope="col">Ist · GMS</th>
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((row) =>
              row.changes.map((change) => (
                <tr key={row.type + "/" + row.instanceNumber + "/" + change.field}>
                  <th scope="row" data-label="Instanz">
                    {row.type} {row.instanceNumber}
                  </th>
                  <td data-label="Objekt und Position">
                    <Identifier value={row.objectName} />
                    <br />
                    Soll {row.expectedPosition ?? "–"} · Ist {row.actualPosition ?? "–"}
                  </td>
                  <td data-label="Abweichung">{labels[change.field]}</td>
                  <td data-label="Soll">
                    <Sample side="Soll" value={change.expected} />
                  </td>
                  <td data-label="Ist">
                    <Sample side="Ist" value={change.actual} />
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </TableScroll>
      {total > size ? (
        <nav aria-label="Seite der Abweichungen" className="app-pager">
          <Button disabled={disabled || offset === 0} onClick={() => onPage(offset - size)}>
            Zurück
          </Button>
          <span role="status">
            Objekte {number(offset + 1)}–{number(offset + rows.length)} von {number(total)}
          </span>
          <Button
            disabled={disabled || offset + rows.length >= total}
            onClick={() => onPage(offset + size)}
          >
            Weiter
          </Button>
        </nav>
      ) : null}
    </>
  );
}

function History({ scope, version }: Props) {
  const { data, isPending, error, refetch } = useQuery(comparisons(scope, version));
  if (error) {
    return (
      <div role="alert">
        {failed(error)} <Button onClick={() => void refetch()}>Neu laden</Button>
      </div>
    );
  }
  if (isPending) {
    return <progress aria-label="Vergleiche werden geladen" />;
  }
  if (!data.length) {
    return <p>Für diese Lieferung ist noch kein Vergleich protokolliert.</p>;
  }
  return (
    <div className="app-form">
      <strong>Protokollierte Vergleiche ({number(data.length)})</strong>
      {data.map((item) => (
        <details key={item.version}>
          <summary>
            Nr. {item.version} · {kind[item.mode]} ·{" "}
            {item.summary.ok ? "Übereinstimmung" : "Mit Abweichungen"} · {item.reference}
          </summary>
          <p>
            {item.author} · {new Date(item.createdAt).toLocaleString("de-CH")}
          </p>
          <Result summary={item.summary} />
          <Hashes data={item} />
        </details>
      ))}
    </div>
  );
}

export function GmsComparison({ scope, version }: Props) {
  const [open, setOpen] = useState(false);
  const region = useId();
  return (
    <div className="app-form">
      <div className="app-list-toolbar">
        <Button
          variant={open ? "secondary" : "primary"}
          aria-expanded={open}
          aria-controls={region}
          onClick={() => setOpen(!open)}
        >
          {open ? "GMS-Vergleich schliessen" : "GMS vergleichen"}
        </Button>
      </div>
      <div hidden={!open} id={region}>
        {open ? (
          <div className="app-form">
            <ComparisonForm scope={scope} version={version} />
            <History scope={scope} version={version} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function ComparisonForm({ scope, version }: Props) {
  const client = useQueryClient();
  const [file, setFile] = useState<File>();
  const [generation, setGeneration] = useState(0);
  const [preview, setPreview] = useState<GmsPreview>();
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [review, setReview] = useState(0);
  const [issue, setIssue] = useState("");
  const [notice, setNotice] = useState("");
  function change(next: File | undefined) {
    setFile(next);
    setPreview(undefined);
    setStale(false);
    setIssue("");
    setNotice("");
  }
  function report(error: unknown, operation: "record" | "preview") {
    const status = problemOf(error)?.status;
    if (status === 409) {
      setStale(true);
      setIssue("Die Vorschau ist veraltet. Bitte den Auszug erneut prüfen.");
    } else if (status === 401 || status === 403 || status === 404) {
      change(undefined);
      setGeneration((key) => key + 1);
      setIssue(failed(error));
    } else {
      const message = problemOf(error)?.message;
      setIssue(
        message ??
          (operation === "record"
            ? "Speicherung nicht bestätigt. Bitte den Verlauf prüfen und bei Bedarf erneut speichern."
            : failed(error)),
      );
    }
  }
  async function inspect(pageOffset?: number) {
    if (!file || busy) {
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      const next = await checkGms(scope, version, file, pageOffset ?? 0);
      if (pageOffset !== undefined && preview?.fingerprint !== next.fingerprint) {
        setStale(true);
        setIssue("Die Vorschau ist veraltet. Bitte den Auszug erneut prüfen.");
        return;
      }
      if (pageOffset === undefined) {
        setStale(false);
        setReview((value) => value + 1);
      }
      setPreview(next);
    } catch (error) {
      report(error, "preview");
    } finally {
      setBusy(false);
    }
  }
  async function record(decision: Parameters<typeof recordGms>[3]) {
    if (!preview || !file || busy || stale) {
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      const saved = await recordGms(scope, version, file, decision);
      change(undefined);
      setGeneration((key) => key + 1);
      setNotice("Vergleich Nr. " + saved.version + " protokolliert. Der Auszug wurde verworfen.");
      await client.invalidateQueries({ queryKey: comparisons(scope, version).queryKey });
    } catch (error) {
      report(error, "record");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app-form">
      <fieldset className="app-fieldset" disabled={busy}>
        <legend>GMS mit freigegebener Lieferung {version} vergleichen</legend>
        <Field
          key={generation}
          label="GMS-Auszug"
          type="file"
          required
          accept=".json,application/json"
          hint="Unabhängiger JSON-Auszug in UTF-8, bis 16 MB. Die Rohdatei wird nicht gespeichert."
          onChange={(event) =>
            change("files" in event.currentTarget ? event.currentTarget.files?.[0] : undefined)
          }
        />
        <details>
          <summary>Format und Beispiel</summary>
          <p>
            Je Objekt den vollständigen Namen, Typ, Instanznummer, Einheitencode (ohne Einheit null)
            und die geordnete Zustandsliste angeben. Positionen zählen ab 1.
          </p>
          <code>
            {JSON.stringify(
              {
                controller: "AAA",
                deviceInstance: 1_500_228,
                objects: [
                  {
                    objectName: "B015_228_1111_AAA_AblTem01_AI01",
                    type: "AI",
                    instanceNumber: 27,
                    unitCode: 62,
                    stateTexts: [],
                  },
                ],
              },
              null,
              2,
            )}
          </code>
        </details>
        <Button
          variant={preview ? "secondary" : "primary"}
          onClick={() => void inspect()}
          disabled={!file || busy}
        >
          Auszug prüfen
        </Button>
      </fieldset>
      <div role="alert" className="app-form-alert">
        {issue}
      </div>
      <div role="status">{busy ? "Bitte warten …" : notice}</div>
      {preview ? (
        <div className="app-form">
          <div role="status">
            <Result summary={preview.summary} />
          </div>
          <Differences
            preview={preview}
            onPage={(offset) => void inspect(offset)}
            disabled={busy || stale}
          />
          <Hashes data={preview} />
          <Decision
            fingerprint={preview.fingerprint}
            review={review}
            save={record}
            disabled={busy || stale}
          />
        </div>
      ) : null}
    </div>
  );
}

function Decision({
  review,
  fingerprint,
  save,
  disabled,
}: {
  readonly fingerprint: string;
  readonly review: number;
  readonly save: (decision: Parameters<typeof recordGms>[3]) => Promise<void>;
  readonly disabled: boolean;
}) {
  const [mode, setMode] = useState<ComparisonMode>("local");
  const [reference, setReference] = useState("");
  const [protocolFor, setProtocolFor] = useState<number>();
  const [confirmedFor, setConfirmedFor] = useState<number>();
  const protocol = protocolFor === review;
  const confirmed = confirmedFor === review;
  const setConfirmed = (checked: boolean) => setConfirmedFor(checked ? review : undefined);
  const setProtocol = (checked: boolean) => setProtocolFor(checked ? review : undefined);
  const valid = isEvidenceReference(reference.trim());
  const ready = valid && confirmed && (mode === "local" || protocol);
  function submit() {
    if (!ready || disabled) {
      return;
    }
    const data = { reference: reference.trim(), fingerprint, confirm: true } as const;
    void save(mode === "integrator" ? { ...data, mode, protocol: true } : { ...data, mode });
  }
  return (
    <fieldset className="app-fieldset app-ede-submit" disabled={disabled}>
      <legend>Ergebnis festhalten</legend>
      <div className="app-form-row">
        <Field
          label="Art des Vergleichs"
          value={mode}
          options={COMPARISON_MODES.map((value) => ({ value, label: kind[value] }))}
          onChange={(event) => {
            const choice = COMPARISON_MODES.find((option) => option === event.currentTarget.value);
            if (choice) {
              setMode(choice);
            }
            setConfirmed(false);
            setProtocol(false);
          }}
        />
        <Field
          label="Nachweisverweis"
          required
          maxLength={120}
          autoComplete="off"
          placeholder="Ablage/Test-17"
          value={reference}
          hint="Kennung in der geschützten Ablage, ohne Link oder Zugangsdaten."
          error={
            reference && !valid
              ? "Kennung mit 3 bis 120 Zeichen ohne Adresse eingeben. Punkte nur vor Nummern wie in Nachweis.17."
              : undefined
          }
          onChange={(event) => {
            setReference(event.currentTarget.value);
            setConfirmed(false);
            setProtocol(false);
          }}
        />
      </div>
      {mode === "integrator" ? (
        <label>
          <input
            type="checkbox"
            checked={protocol}
            onChange={(event) => setProtocol(event.currentTarget.checked)}
          />{" "}
          Importprotokoll des Integrators für diese Lieferung geprüft
        </label>
      ) : (
        <p>Eine lokale Probe bestätigt keinen Import im Ziel-GMS.</p>
      )}
      <label>
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.currentTarget.checked)}
        />{" "}
        Ergebnis geprüft, einschliesslich aller Abweichungen
      </label>
      <p>
        Gespeichert bleiben die Zusammenfassung mit Prüfsummen und Verweis. Die einzelnen
        Abweichungen sind nur hier sichtbar.
      </p>
      <Button variant="primary" disabled={!ready || disabled} onClick={submit}>
        Vergleich protokollieren
      </Button>
    </fieldset>
  );
}
