import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  approveEde,
  deliveriesQuery,
  deliveryKey,
  deliveryQuery,
  downloadEde,
  prepareEde,
} from "../../api/delivery-queries.ts";
import type { DeliveryHeader, DeliveryOverview } from "../../api/delivery-queries.ts";
import type { InstanceScope } from "../../api/instance-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Dialog, Field } from "../../design-system/index.ts";
import { TableScroll } from "../../shell/TableScroll.tsx";
import { originNames } from "./origins.ts";
import { GmsComparison } from "./GmsComparison.tsx";
import "./ede.css";

const count = (n: number) => n.toLocaleString("de-CH");
function failure(error: unknown) {
  return (
    problemOf(error)?.message ?? "Die Lieferung ist gerade nicht verfügbar. Bitte erneut versuchen."
  );
}
function reference(revision: DeliveryHeader["revision"]) {
  return revision
    ? `SPS-Revision ${count(revision.number)} · ${revision.name}`
    : "Noch keine SPS-Revision";
}
const date = (stamp: string) => new Date(stamp).toLocaleString("de-CH");

export function Deliveries(scope: InstanceScope) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        aria-label="EDE-Lieferungen"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Lieferungen
      </Button>
      {open ? <Overview scope={scope} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Overview({
  scope,
  onClose,
}: {
  readonly scope: InstanceScope;
  readonly onClose: () => void;
}) {
  const [selected, select] = useState<number>();
  const { data, isPending, error, refetch } = useQuery(deliveriesQuery(scope));
  const client = useQueryClient();
  const prepare = useMutation({
    mutationFn: (previous: number) => prepareEde(scope, previous),
    onError: () => client.invalidateQueries({ queryKey: deliveryKey(scope) }),
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: deliveryKey(scope) });
      select(result.version);
    },
  });
  const current =
    selected === undefined
      ? data?.deliveries[0]
      : data?.deliveries.find((entry) => entry.version === selected);
  // Den beim Öffnen sichtbaren Stand auch während Live-Updates festhalten.
  if (selected === undefined && current) {
    select(current.version);
  }
  return (
    <Dialog wide open title="EDE-Lieferungen" onRequestClose={onClose}>
      <div className="app-form app-ede">
        {isPending ? <progress aria-label="Lieferungen werden geladen" /> : null}
        {error ? (
          <div role="alert">
            {failure(error)} <Button onClick={() => void refetch()}>Neu laden</Button>
          </div>
        ) : null}
        {data && !error ? (
          <>
            <div className="app-list-toolbar">
              <strong>{data.controller} · gespeicherter Arbeitsstand</strong>
              <span>
                {count(data.confirmed)} von {count(data.total)} bestätigt
              </span>
            </div>
            <p>
              Vorschlag EDE {data.format.layout} · InfraLink {data.format.edition} ·{" "}
              {data.format.encoding} · vier CSV-Dateien mit Semikolon. Zielvorgabe des Integrators
              offen (OP-02).
            </p>
            <div className="app-list-toolbar">
              <span>{reference(data.revision)}</span>
              {data.canPrepare ? (
                <Button
                  variant={current ? "secondary" : "primary"}
                  onClick={() => prepare.mutate(data.deliveries[0]?.version ?? 0)}
                  disabled={data.total === 0 || data.confirmed !== data.total || prepare.isPending}
                >
                  {prepare.isPending ? "Vorbereitung läuft …" : "Lieferung vorbereiten"}
                </Button>
              ) : null}
            </div>
            {data.total === 0 ? (
              <p>Der Controller enthält noch keine Objekte.</p>
            ) : data.confirmed !== data.total ? (
              <p className="app-note">
                Für eine neue Lieferung zuerst unter «Instanzen» alle programmierten Nummern
                belegen. Die EDE-Prüfausgabe bleibt verfügbar.
              </p>
            ) : null}
            <div className="app-form-alert" role="alert">
              {prepare.error ? failure(prepare.error) : ""}
            </div>
            {current ? (
              <>
                <Field
                  label="Gespeicherte Lieferung"
                  options={data.deliveries.map((entry) => ({
                    value: String(entry.version),
                    label:
                      "Nr. " +
                      entry.version +
                      " · " +
                      (entry.approval ? "Freigegeben" : "Vorbereitet") +
                      " · " +
                      count(entry.count) +
                      " Objekte · " +
                      date(entry.createdAt),
                  }))}
                  value={String(current.version)}
                  onChange={(e) => select(Number(e.currentTarget.value))}
                />
                <Delivery
                  key={current.version}
                  scope={scope}
                  entry={current}
                  canRelease={data.canRelease}
                />
              </>
            ) : (
              <p>Keine Lieferung vorbereitet.</p>
            )}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}

type DeliveryProps = {
  readonly scope: InstanceScope;
  readonly entry: DeliveryHeader;
  readonly canRelease: DeliveryOverview["canRelease"];
};
const LIMIT = 50;
function Delivery({ scope, entry, canRelease }: DeliveryProps) {
  const [offset, setOffset] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const client = useQueryClient();
  const { data, isPending, isPlaceholderData, error, refetch } = useQuery({
    ...deliveryQuery(scope, entry.version, offset, LIMIT),
    placeholderData: keepPreviousData,
  });
  const loading = isPending || isPlaceholderData;
  const page = offset / LIMIT + 1;
  const canGoBack = !loading && offset > 0;
  const canContinue = !loading && !error && offset + LIMIT < entry.count;
  const download = useMutation({ mutationFn: () => downloadEde(scope, entry) });
  const approve = useMutation({
    mutationFn: () => approveEde(scope, entry),
    onSettled: async () => {
      setConfirm(false);
      await client.invalidateQueries({ queryKey: deliveryKey(scope) });
    },
  });
  const issue = approve.error ?? download.error;
  return (
    <>
      <div className="app-list-toolbar">
        <strong>
          Nr. {entry.version} · {entry.controller} · {count(entry.count)} Objekte
        </strong>
        <Button
          variant={canRelease ? "secondary" : "primary"}
          disabled={download.isPending}
          onClick={() => download.mutate()}
        >
          {download.isPending ? "ZIP wird geladen …" : "ZIP herunterladen"}
        </Button>
      </div>
      <p>
        Vorbereitet von {entry.author} am {date(entry.createdAt)} · {reference(entry.revision)} ·
        Device Instance {entry.deviceInstance}
      </p>
      <p>
        Vorschlag EDE {entry.format.layout} · InfraLink {entry.format.edition} ·{" "}
        {entry.format.encoding} · Trennzeichen «{entry.format.delimiter}»
      </p>
      <code>ZIP · SHA-256 · {entry.checksum}</code>
      {entry.approval && canRelease ? (
        <GmsComparison scope={scope} version={entry.version} />
      ) : null}
      <details className="app-ede-files" open={!entry.approval}>
        <summary>Prüfsummen der vier CSV-Dateien</summary>
        <dl>
          {entry.files.map((f) => (
            <div key={f.name}>
              <dt>
                <strong>{f.name}</strong> · {count(f.bytes)} Bytes
              </dt>
              <dd>
                <code>{f.checksum}</code>
              </dd>
            </div>
          ))}
        </dl>
      </details>
      {entry.approval ? (
        <p className="app-note">
          Freigegeben durch {entry.approval.author} am {date(entry.approval.createdAt)}. Der
          GMS-Import ist separat nachzuweisen.
        </p>
      ) : canRelease ? (
        <div className="app-form app-ede-submit">
          <label>
            <input
              type="checkbox"
              checked={confirm}
              disabled={approve.isPending || loading || !data || !!error}
              onChange={(e) => setConfirm(e.currentTarget.checked)}
            />{" "}
            Lieferung {entry.version} mit {count(entry.count)} Objekten und den vier Dateien geprüft
          </label>
          <div className="app-list-toolbar">
            <span>Die Freigabe bestätigt nur diese Lieferung.</span>
            <Button
              variant="primary"
              disabled={!confirm || approve.isPending || loading || !data || !!error}
              onClick={() => approve.mutate()}
            >
              Zur Übergabe freigeben
            </Button>
          </div>
        </div>
      ) : (
        <p>Nur die Bauherrschaft kann die Lieferung zur Übergabe freigeben.</p>
      )}
      <div role="alert" className="app-form-alert">
        {issue ? failure(issue) : ""}
      </div>
      {error ? (
        <div role="alert">
          {failure(error)} <Button onClick={() => void refetch()}>Erneut laden</Button>
        </div>
      ) : null}
      {isPending ? <progress aria-label="Instanzliste wird geladen" /> : null}
      {data && !error ? (
        <>
          <details>
            <summary>Quellen der Nummern ({count(data.sources.length)})</summary>
            {data.sources.map((s) => (
              <p key={s.version}>
                Nr. {s.version} · {originNames[s.kind]} · {s.revision}
                <br />
                <code>SHA-256 · {s.checksum}</code>
              </p>
            ))}
          </details>
          <div className="app-ede-assignments" inert={isPlaceholderData}>
            <TableScroll key={offset} label="Gespeicherte Zuordnungen">
              <table className="il-table app-ede-rows">
                <thead>
                  <tr>
                    <th scope="col">Instanz</th>
                    <th scope="col">Object Name</th>
                    <th scope="col">Einheitencode</th>
                    <th scope="col">Zustandstexte</th>
                    <th scope="col">Quelle</th>
                  </tr>
                </thead>
                <tbody>
                  {data.assignments.map((row) => (
                    <tr key={row.objectName}>
                      <th scope="row" data-label="Instanz">
                        {row.type} {row.instanceNumber}
                      </th>
                      <td data-label="Object Name">{row.objectName}</td>
                      <td data-label="Einheitencode">{row.unitCode ?? "–"}</td>
                      <td data-label="Zustandstexte">
                        {row.stateTexts.length ? row.stateTexts.join(" / ") : "–"}
                      </td>
                      <td data-label="Quelle">Nr. {row.importVersion}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          </div>
        </>
      ) : null}
      {entry.count > LIMIT ? (
        <nav className="app-pager" aria-label="Seite der Lieferung">
          <Button
            aria-disabled={!canGoBack}
            onClick={canGoBack ? () => setOffset(offset - LIMIT) : undefined}
          >
            Zurück
          </Button>
          <span role="status">
            {error
              ? `Seite ${count(page)} konnte nicht geladen werden`
              : loading || !data
                ? `Seite ${count(page)} wird geladen …`
                : `${count(offset + 1)}–${count(offset + data.assignments.length)} von ${count(entry.count)}`}
          </span>
          <Button
            aria-disabled={!canContinue}
            onClick={canContinue ? () => setOffset(offset + LIMIT) : undefined}
          >
            Weiter
          </Button>
        </nav>
      ) : null}
    </>
  );
}
