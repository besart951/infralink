import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { listQuery, planKey, resolveCase } from "../../api/plan-queries.ts";
import type { PlanData, PlanScope } from "../../api/plan-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { Button, Dialog, Field, Tag } from "../../design-system/index.ts";
import { positionTitle } from "./RevisionDetails.tsx";

import { caseState, decodeTarget, encodeTarget } from "./plan-review.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
type Props = { scope: PlanScope; data: PlanData; busy: boolean };
type Case = PlanData["cases"][number];
function CaseEditor({
  scope,
  data,
  entry,
  done,
  cancel,
}: Omit<Props, "busy"> & { entry: Case; done: () => void; cancel: () => void }) {
  const [target, setTarget] = useState("");
  const [note, setNote] = useState("");
  const [version] = useState(data.version);
  const session = useQuery(sessionQuery);
  const client = useQueryClient();
  const resolve = useMutation({
    mutationFn: async () => {
      await verifyDraftSession(client, session.data);
      return resolveCase(scope, {
        version,
        origin: entry.origin,
        previousId: entry.previousId,
        targetId: decodeTarget(target),
        note,
      });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: planKey(scope) });
      done();
    },
  });
  return (
    <div className="plan-form">
      <UnsavedChangesGuard
        dirty={!!target || !!note}
        formSaving={resolve.isPending}
        onDiscard={done}
      />
      <strong>{entry.label} · Fall klären</strong>
      <p>
        Eine fehlende Position zuerst im Plan markieren und speichern. Die Zuordnung zum Feldgerät
        wird separat bestätigt.
      </p>
      <Field
        label="Fall entscheiden"
        options={[
          { value: "", label: "Bitte wählen …" },
          ...data.drawing.positions.map((p, i) => ({
            value: encodeTarget(p.id),
            label: positionTitle(p, i),
          })),
          { value: "remove", label: "Entfall bestätigen" },
        ]}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      />
      <Field
        label="Begründung"
        value={note}
        maxLength={500}
        onChange={(e) => setNote(e.target.value)}
      />
      {version !== data.version ? (
        <p role="alert">Plan inzwischen geändert. Bitte erneut öffnen.</p>
      ) : null}
      {resolve.isError ? (
        <p role="alert">
          {problemOf(resolve.error)?.message ?? "Entscheid konnte nicht gespeichert werden."}
        </p>
      ) : null}
      <div className="plan-actions">
        <Button disabled={resolve.isPending} onClick={cancel}>
          Abbrechen
        </Button>
        <Button
          variant="primary"
          disabled={version !== data.version || resolve.isPending || !target || !note.trim()}
          onClick={() => resolve.mutate()}
        >
          Entscheid bestätigen
        </Button>
      </div>
    </div>
  );
}
function ComparisonLink({ data, scope }: Omit<Props, "busy">) {
  const list = useQuery(listQuery(scope));
  const active = list.data?.revisions.find(
    (r) => r.seriesId === data.revision.seriesId && r.status === "active",
  );
  return active ? (
    <Link
      to="/m/$tenantId/projekte/$projectId/plaene/$planId/vergleich/$fromId"
      params={{ ...scope, fromId: active.id }}
      className="il-btn"
    >
      Vergleichen
    </Link>
  ) : null;
}
export function RevisionActions({ scope, data, busy }: Props) {
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState<Case>();
  const [discard, setDiscard] = useState(false);
  const { status } = data.revision;
  const count = data.cases.filter((c) => c.action === "defer").length;
  return (
    <>
      {status === "archived" ? <Tag>Archiviert</Tag> : null}
      {status === "review" ? (
        <>
          <Tag>In Prüfung</Tag>
          {!busy ? <ComparisonLink scope={scope} data={data} /> : null}
        </>
      ) : null}
      {data.cases.length ? (
        <Button disabled={busy} onClick={() => setShow(true)}>
          Klärfälle · {count} offen
        </Button>
      ) : null}
      {show ? (
        <Dialog
          open
          title={"Klärfälle · Rev. " + data.revision.index}
          onRequestClose={() => {
            if (editing) {
              setDiscard(true);
            } else {
              setShow(false);
            }
          }}
        >
          <div className="plan-form">
            {editing ? (
              <CaseEditor
                scope={scope}
                data={data}
                entry={editing}
                done={() => {
                  setEditing(undefined);
                  setDiscard(false);
                }}
                cancel={() => setDiscard(true)}
              />
            ) : (
              data.cases.map((c) => {
                const pos = data.drawing.positions.findIndex((p) => p.id === c.targetId),
                  p = data.drawing.positions[pos];
                return (
                  <section key={c.origin + ":" + c.previousId} className="plan-section">
                    <div className="plan-headline">
                      <strong>{c.label}</strong>
                      <Tag>{caseState[c.action]}</Tag>
                    </div>
                    <Link
                      to="/m/$tenantId/projekte/$projectId/plaene/$planId"
                      params={{ ...scope, planId: c.origin }}
                    >
                      Ausgangsplan öffnen
                    </Link>
                    {p ? <span>{positionTitle(p, pos)}</span> : null}
                    {c.note ? <p>{c.note}</p> : null}
                    {status === "active" && data.canEdit && c.action === "defer" ? (
                      <Button onClick={() => setEditing(c)}>Fall klären</Button>
                    ) : null}
                  </section>
                );
              })
            )}
          </div>
        </Dialog>
      ) : null}
      {discard ? (
        <Dialog
          open
          title="Entscheid verwerfen?"
          onRequestClose={() => setDiscard(false)}
          footer={
            <>
              <Button onClick={() => setDiscard(false)}>Weiter bearbeiten</Button>
              <Button
                variant="danger"
                onClick={() => {
                  setEditing(undefined);
                  setDiscard(false);
                }}
              >
                Verwerfen
              </Button>
            </>
          }
        >
          Noch nicht bestätigte Angaben gehen verloren.
        </Dialog>
      ) : null}
    </>
  );
}
