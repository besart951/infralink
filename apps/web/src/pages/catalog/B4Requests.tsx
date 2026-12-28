import { b4RequestPart, isInvalidRoomCode } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import type { B4RequestDto } from "../../api/catalog-queries.ts";
import { b4RequestsQuery, catalogKey, currentCatalogQuery } from "../../api/catalog-queries.ts";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { Button, Dialog, EmptyState, Field, Tag } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { useNotify } from "../../feedback/toaster.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";
import { dateTimeText } from "../controller/review-labels.ts";
import { dateLabel, failureText } from "./shared.ts";

type Props = { readonly tenantId: string; readonly manage: boolean; readonly request: boolean };
type RequestRow = B4RequestDto;

function statusLabel(status: RequestRow["status"]): string {
  switch (status) {
    case "open":
      return "offen";
    case "approved":
      return "freigegeben";
    case "rejected":
      return "abgelehnt";
    default:
      return status satisfies never;
  }
}

/**
 * B4-Anträge (FA-406, FA-407): Planer und Bauherr beantragen eine fehlende Kombination; Bauherr/MTE entscheidet.
 * Eine Freigabe veröffentlicht sofort eine neue Katalogversion mit der Kombination.
 */
export function B4Requests({ tenantId, manage, request }: Props) {
  const rows = useQuery(b4RequestsQuery(tenantId));
  const [deciding, setDeciding] = useState<RequestRow>();
  return (
    <>
      {request ? <NewRequest tenantId={tenantId} /> : null}
      {rows.isError ? <LoadError error={rows.error} onRetry={() => void rows.refetch()} /> : null}
      {rows.data === undefined ? null : rows.data.length === 0 ? (
        <EmptyState title="Keine Anträge" text="Noch wurde keine B4-Kombination beantragt." />
      ) : (
        <TableScroll label="B4-Anträge">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">B4-Anträge</caption>
            <thead>
              <tr>
                <th scope="col">Datum</th>
                <th scope="col">Anlage</th>
                <th scope="col">Kombination</th>
                <th scope="col">Begründung</th>
                <th scope="col">Status</th>
                {manage ? <th scope="col">Entscheid</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.data.map((row) => (
                <tr key={row.id}>
                  <td className="il-mono">{dateLabel(row.createdAt)}</td>
                  <td className="il-mono">{row.plantCode}</td>
                  <td className="il-mono">
                    {row.systemPart} + {row.apparatus}
                  </td>
                  <td>{row.reason}</td>
                  <td>
                    <Tag>{statusLabel(row.status)}</Tag>
                    {row.decisionNote === null ? null : ` ${row.decisionNote}`}
                  </td>
                  {manage ? (
                    <td>
                      {row.status === "open" ? (
                        <Button size="sm" onClick={() => setDeciding(row)}>
                          Entscheiden
                        </Button>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {deciding === undefined ? null : (
        <DecideDialog tenantId={tenantId} row={deciding} onClose={() => setDeciding(undefined)} />
      )}
    </>
  );
}

/** FA-406/407 · Eigene offene Anträge und Entscheide zur gewählten Anlage. */
export function DeviceRequests({
  tenantId,
  plantCode,
  userId,
}: {
  readonly tenantId: string;
  readonly plantCode: number;
  readonly userId: string;
}) {
  const requests = useQuery(b4RequestsQuery(tenantId));
  if (requests.isError) {
    return <LoadError error={requests.error} onRetry={() => void requests.refetch()} />;
  }
  const own = requests.data?.filter(
    (row) => row.requestedBy === userId && row.plantCode === plantCode,
  );
  if (!own?.length) {
    return null;
  }
  const decisions = own
    .filter((row) => row.status !== "open")
    .sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""));
  return (
    <div role="status" className="app-form">
      {own
        .filter((row) => row.status === "open")
        .map((row) => (
          <p key={row.id}>
            {row.systemPart} + {row.apparatus} · wartet auf B4-Freigabe
          </p>
        ))}
      {decisions.length > 0 ? (
        <details>
          <summary>Eigene B4-Entscheide ({decisions.length})</summary>
          {decisions.map((row) => (
            <p key={row.id}>
              <strong>
                {row.systemPart} + {row.apparatus} · {statusLabel(row.status)}
              </strong>
              {row.decidedAt ? " · " + dateTimeText(row.decidedAt) : null}
              {row.decisionNote ? " · " + row.decisionNote : null}
            </p>
          ))}
        </details>
      ) : null}
    </div>
  );
}

function designations(entries: ReadonlyArray<{ readonly code: string; readonly name: string }>) {
  return [
    { value: "", label: "Bitte wählen" },
    ...entries.map((entry) => ({ value: entry.code, label: `${entry.code} · ${entry.name}` })),
  ];
}

/** Progressive Disclosure: Apparat erst nach dem Anlageteil, beide aus der Liste B4 «Bezeichnung». */
export function NewRequest({
  tenantId,
  initialPlantCode,
  initialSystemPart,
  onClose,
}: {
  readonly tenantId: string;
  readonly initialPlantCode?: number;
  readonly initialSystemPart?: string | undefined;
  readonly onClose?: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const catalog = useQuery(currentCatalogQuery(tenantId));
  const [plantCode, setPlantCode] = useState(initialPlantCode?.toString() ?? "");
  const [systemPart, setSystemPart] = useState(initialSystemPart ?? "");
  const [apparatus, setApparatus] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();

  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/b4-requests", {
          params: { header: tenantHeader(tenantId) },
          body: {
            plantCode: Number(plantCode),
            systemPart,
            apparatus,
            reason: reason.trim(),
            fieldDeviceId: null,
          },
        }),
      ),
    onSuccess: async () => {
      setError(undefined);
      setSystemPart("");
      setApparatus("");
      setReason("");
      await queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) });
      notify("B4-Antrag gestellt", "ok");
      onClose?.();
    },
    onError: (failure) => setError(failureText(failure)),
  });

  const plantValid = /^\d{4}$/.test(plantCode);
  const ready =
    plantValid &&
    Boolean(b4RequestPart(systemPart)) &&
    apparatus !== "" &&
    reason.trim().length >= 3;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready && !create.isPending) {
      create.mutate();
    }
  }

  const form = (
    <form
      inert={create.isPending}
      className="app-form"
      aria-labelledby="b4-new-title"
      onSubmit={submit}
    >
      <h3 id="b4-new-title" className="app-section-title">
        Fehlende Kombination beantragen
      </h3>
      {catalog.isError ? (
        <div role="alert">
          Katalog konnte nicht geladen werden.{" "}
          <Button type="button" onClick={() => void catalog.refetch()}>
            Erneut versuchen
          </Button>
        </div>
      ) : null}
      <div className="app-form-row">
        <Field
          label="Anlageart (4-stellig)"
          value={plantCode}
          required
          mono
          inputMode="numeric"
          maxLength={4}
          placeholder="4211"
          onChange={(event) => setPlantCode(event.target.value.trim())}
        />
        {plantValid ? (
          <Field
            label="Anlageteil"
            value={systemPart}
            required
            options={designations(
              (catalog.data?.systemParts ?? []).filter((part) => !isInvalidRoomCode(part.code)),
            )}
            onChange={(event) => setSystemPart(event.target.value)}
          />
        ) : null}
        {plantValid && systemPart !== "" ? (
          <Field
            label="Apparat"
            value={apparatus}
            required
            options={designations(catalog.data?.apparatus ?? [])}
            onChange={(event) => setApparatus(event.target.value)}
          />
        ) : null}
      </div>
      {apparatus === "" ? null : (
        <Field
          label="Begründung"
          value={reason}
          required
          maxLength={1000}
          hint="Wofür wird die Kombination gebraucht? Bauherr/MTE entscheidet."
          error={error}
          onChange={(event) => setReason(event.target.value)}
        />
      )}
      {apparatus === "" && error !== undefined ? <p className="il-field-error">{error}</p> : null}
      <div className="app-actions">
        {onClose ? (
          <Button type="button" disabled={create.isPending} onClick={onClose}>
            Zurück zum Feldgerät
          </Button>
        ) : null}
        <Button type="submit" variant="primary" disabled={!ready || create.isPending}>
          Antrag stellen
        </Button>
      </div>
    </form>
  );
  return onClose ? (
    <Dialog
      open
      title="B4-Antrag"
      onRequestClose={() => {
        if (!create.isPending) {
          onClose();
        }
      }}
    >
      {form}
    </Dialog>
  ) : (
    form
  );
}

function DecideDialog({
  tenantId,
  row,
  onClose,
}: {
  readonly tenantId: string;
  readonly row: RequestRow;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const invalidPart = isInvalidRoomCode(row.systemPart);
  const decide = useMutation({
    mutationFn: async (approve: boolean) =>
      unwrap(
        await api.POST("/b4-requests/{id}/decision", {
          params: { path: { id: row.id }, header: tenantHeader(tenantId) },
          body: { approve, note: note.trim() === "" ? null : note.trim(), version: row.version },
        }),
      ),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) });
      notify(
        result.status === "approved"
          ? `${row.systemPart} + ${row.apparatus} freigegeben; neue Katalogversion veröffentlicht`
          : "Antrag abgelehnt",
        "ok",
      );
      onClose();
    },
    onError: (failure) => setError(failureText(failure)),
  });
  return (
    <Dialog
      open
      title={`B4-Antrag ${row.systemPart} + ${row.apparatus} in ${row.plantCode}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button disabled={decide.isPending} onClick={() => decide.mutate(false)}>
            Ablehnen
          </Button>
          <Button
            variant="primary"
            disabled={invalidPart || decide.isPending}
            onClick={() => decide.mutate(true)}
          >
            Freigeben
          </Button>
        </>
      }
    >
      <div className="app-form">
        <p>{row.reason}</p>
        {invalidPart ? (
          <p className="il-field-error">
            Ungültiges Raum- oder Zonenkürzel. Antrag ablehnen und mit R01–R99 oder Z01–Z99 neu
            stellen.
          </p>
        ) : (
          <p className="app-note">
            Freigabe veröffentlicht sofort eine neue Katalogversion mit der Kombination für den
            ganzen Anlageart-Bereich. Bei Ablehnung muss das Gerät umgestellt werden.
          </p>
        )}
        <Field
          label="Bemerkung zum Entscheid"
          value={note}
          maxLength={1000}
          error={error}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
    </Dialog>
  );
}
