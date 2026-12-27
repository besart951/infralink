import { hardwareBalance, HW_POINTS } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { hardwareKey, saveWiring, wiringHistory, wiringQuery } from "../../api/hardware-queries.ts";
import type { ControllerScope, Wiring, ModuleInput } from "../../api/hardware-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { Button, Chip, Dialog, DraftStatus, Field, Tag } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { downloadBlob } from "../../exports/download.ts";
import { ChannelEditor } from "./ChannelEditor.tsx";
import { HardwarePoints } from "./HardwarePoints.tsx";
import type { Balance } from "./hardware-edit.ts";
import { ConflictChoices } from "../../drafts/ConflictChoices.tsx";
import type { Decisions } from "../../drafts/merge-fields.ts";
import { mergeWiring } from "./merge-wiring.ts";
import { balanceColumns, balanceRows, wiringSheets } from "./wiring-output.ts";

function Overview({ balance }: { balance: Balance }) {
  return (
    <div className="app-table-scroll" role="region" aria-label="Kanalbilanz" tabIndex={0}>
      <table className="il-table app-table app-eng-overview">
        <caption className="il-visually-hidden">Bedarf gemäss AP bis AS und Kanalbilanz</caption>
        <thead>
          <tr>
            {balanceColumns.map((name) => (
              <th key={name}>{name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {balanceRows(balance).map(([kind, ...values]) => (
            <tr key={kind}>
              <td className="il-mono">
                <strong>{kind}</strong>
              </td>
              {values.map((n, i) => (
                <td key={i} data-risk={i >= 5 && n > 0}>
                  {n}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function same(a: Wiring, b: Wiring) {
  return a.version === b.version && a.sourceKey === b.sourceKey;
}

type Props = { scope: ControllerScope; controller: string };
export function HardwarePanel({ scope, controller }: Props) {
  const [revision, showRevision] = useState<number>();
  const [draft, edit] = useState<{ base: Wiring; work: Wiring }>();
  const [selected, activate] = useState<string>();
  const [openPoints, showPoints] = useState(false);
  const [discard, askDiscard] = useState(false);
  const [notice, notify] = useState("");
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const view = useQuery(wiringQuery(scope, revision));
  const history = useQuery({
    ...wiringHistory(scope),
    enabled: view.data?.canReadHistory === true,
  });
  const saving = useMutation({
    mutationFn: async (plan: Wiring) => {
      await verifyDraftSession(client, session.data);
      return saveWiring(scope, {
        version: plan.version,
        sourceKey: plan.sourceKey,
        modules: plan.modules,
      });
    },
    onSuccess: (plan) => {
      client.setQueryData(wiringQuery(scope).queryKey, plan);
      edit(undefined);
      notify("Kanalbelegung v" + plan.version + " gespeichert.");
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: hardwareKey(scope) });
    },
  });
  const download = useMutation({
    mutationFn: async (data: Wiring) => {
      const fresh = await client.fetchQuery({
        ...wiringQuery(scope, revision),
        staleTime: 0,
        retry: false,
      });
      if (!same(fresh, data)) {
        notify("Stand geändert. Bitte vor dem Export erneut prüfen.");
        return;
      }
      const { tabularWorkbook } = await import("../../exports/tabular.ts");
      downloadBlob(
        await tabularWorkbook(wiringSheets(fresh)),
        "Kanalbelegung-" + controller + "-v" + fresh.version + ".xlsx",
      );
    },
  });
  const saved = view.data;
  const plan = draft?.work ?? saved;
  const failed = view.isError;
  const blocked = failed && [401, 403, 404].includes(problemOf(view.error)?.status ?? 0);
  if (blocked || (!plan && failed)) {
    return <LoadError error={view.error} onRetry={() => void view.refetch()} />;
  }
  if (!plan) {
    return <p role="status">Anschlüsse werden geladen …</p>;
  }
  const modules = plan.modules;
  const balance = hardwareBalance(plan.needs, modules, plan.expiredPoints);
  const index = Math.max(
    0,
    modules.findIndex((m) => m.id === selected),
  );
  const unit = modules[index];
  const conflict = draft && saved && (!same(draft.base, saved) || !saved.canEdit);
  const editable = plan.canEdit && !saving.isPending && !conflict && revision === undefined;
  const missing = HW_POINTS.reduce((n, k) => n + balance.byType[k].missing, 0);
  const invalid = balance.errors.length > 0;
  const used = HW_POINTS.reduce((n, k) => n + balance.byType[k].used, 0);
  const baseline = draft?.base ?? saved;
  const fields = draft ? mergeWiring(draft.base.modules, modules, draft.base.modules).fields : 0;
  const dirty = fields > 0;
  function change(updated: Array<ModuleInput>) {
    if (plan && editable) {
      saving.reset();
      notify("");
      if (baseline) {
        edit(
          mergeWiring(baseline.modules, updated, baseline.modules).fields
            ? { base: baseline, work: { ...baseline, modules: updated } }
            : undefined,
        );
      }
    }
  }
  function addModule() {
    const item = { id: crypto.randomUUID(), slot: "", label: "", channels: [] };
    activate(item.id);
    change([...modules, item]);
    showPoints(false);
  }
  function reset() {
    edit(undefined);
    askDiscard(false);
    saving.reset();
    notify("");
  }
  return (
    <>
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <Tag>
            {revision === undefined ? "Arbeitsstand v" + plan.version : "Archiv · v" + revision}
          </Tag>
          <strong>
            {used} belegt · {missing} offen
          </strong>
          {!plan.canEdit ? <Tag>Nur lesen</Tag> : null}
        </div>
        <div className="app-eng-actions">
          {dirty ? (
            <Button disabled={saving.isPending} onClick={() => askDiscard(true)}>
              Verwerfen
            </Button>
          ) : null}
          <Button
            disabled={dirty || failed || download.isPending}
            onClick={() => download.mutate(plan)}
          >
            Belegung exportieren (XLSX)
          </Button>
          {plan.canEdit ? (
            <Button
              variant={conflict ? "secondary" : "primary"}
              disabled={!dirty || !editable || invalid || failed}
              onClick={() => saving.mutate(plan)}
            >
              Alle speichern
            </Button>
          ) : null}
        </div>
      </div>
      {notice ? <p role="status">{notice}</p> : null}
      {plan.canEdit ? <DraftStatus fields={fields} saving={saving.isPending} /> : null}
      {failed ? (
        <div role="alert">
          Verbindung unterbrochen. <Button onClick={() => void view.refetch()}>Erneut laden</Button>
        </div>
      ) : null}
      {conflict && draft && saved ? (
        saved.canEdit ? (
          <Reconcile
            key={saved.version + saved.sourceKey}
            base={draft.base}
            work={draft.work}
            saved={saved}
            apply={(updated) => {
              saving.reset();
              notify("Abgleich übernommen. Bitte Belegung prüfen.");
              edit(
                mergeWiring(saved.modules, updated, saved.modules).fields
                  ? { base: saved, work: { ...saved, modules: updated } }
                  : undefined,
              );
            }}
          />
        ) : (
          <p role="alert">
            Die SPS ist gesperrt oder das Schreibrecht ist entfallen. Der Entwurf bleibt in diesem
            Tab.
          </p>
        )
      ) : null}
      {saving.isError || download.isError ? (
        <p role="alert" className="il-field-error">
          {problemOf(saving.error ?? download.error)?.message ??
            "Aktion fehlgeschlagen. Bitte erneut versuchen."}
        </p>
      ) : null}
      {plan.canReadHistory && !dirty && history.data?.length ? (
        <Field
          label="Belegungsstand"
          value={String(revision ?? "")}
          options={[
            { value: "", label: "Aktuell · Bedarf aus AP–AS" },
            ...history.data.map((h) => ({
              value: String(h.version),
              label:
                "v" +
                h.version +
                " · " +
                new Date(h.at).toLocaleString("de-CH") +
                " · " +
                (h.by ?? "Ehemaliges Mitglied"),
            })),
          ]}
          onChange={(e) => {
            notify("");
            activate(undefined);
            download.reset();
            showRevision(e.target.value ? Number(e.target.value) : undefined);
          }}
        />
      ) : null}
      {history.isError && plan.canReadHistory ? (
        <LoadError error={history.error} onRetry={() => void history.refetch()} />
      ) : null}
      <Overview balance={balance} />
      <div className="app-eng-heading">
        <div className="app-eng-actions" role="group" aria-label="Kanalansicht">
          <Chip active={!openPoints} onClick={() => showPoints(false)}>
            Module ({modules.length})
          </Chip>
          <Chip active={openPoints} onClick={() => showPoints(true)}>
            Offene Punkte ({missing})
          </Chip>
        </div>
        {editable ? (
          <Button disabled={modules.length >= 1024} onClick={addModule}>
            Modul hinzufügen
          </Button>
        ) : null}
      </div>
      {invalid ? (
        <div role="alert" className="app-eng-actions">
          <span className="il-field-error">
            Bitte die gekennzeichneten Module prüfen. Fehlerhafte Anschlüsse zählen nicht als
            belegt.
          </span>
          <Button
            size="sm"
            onClick={() => {
              const first = balance.errors[0];
              if (first) {
                showPoints(false);
                activate(modules[first.moduleIndex]?.id);
                requestAnimationFrame(() => {
                  const firstField = document.querySelector<HTMLElement>(
                    ".app-eng-fields [aria-invalid=true]",
                  );
                  if (firstField) {
                    firstField.focus();
                  } else {
                    document
                      .querySelector<HTMLButtonElement>(".app-eng-work [data-channel-errors]")
                      ?.click();
                  }
                });
              }
            }}
          >
            Ersten Fehler prüfen
          </Button>
        </div>
      ) : null}
      {openPoints ? (
        <HardwarePoints plan={plan} assigned={balance.assigned} />
      ) : unit ? (
        <>
          <div className="app-eng-modules" role="group" aria-label="Module">
            {modules.map((m, i) => (
              <Chip active={unit.id === m.id} key={m.id} onClick={() => activate(m.id)}>
                {m.slot || "?"} · {m.label || "Neues Modul"}
                {balance.errors.some((e) => e.moduleIndex === i) ? " · Prüfen" : ""}
              </Chip>
            ))}
          </div>
          <ChannelEditor
            key={unit.id + String(revision ?? "current") + plan.version + plan.sourceKey}
            index={index}
            plan={plan}
            balance={balance}
            unit={unit}
            baseline={baseline?.modules.find((v) => v.id === unit.id)}
            editable={editable}
            update={(item) => change(modules.map((m) => (m.id === item.id ? item : m)))}
            remove={() => {
              activate(undefined);
              change(modules.filter((m) => m.id !== unit.id));
            }}
          />
        </>
      ) : (
        <div className="app-eng-empty">
          <strong>Keine Module erfasst</strong>
          <p>
            Die Spalten AP–AS geben den Bedarf je BACnet-Objekt vor.{" "}
            {editable
              ? "Erfassen Sie zuerst ein Modul und weisen Sie die Punkte einzeln zu."
              : "Die Belegung ist noch offen."}
          </p>
        </div>
      )}
      <UnsavedChangesGuard dirty={dirty} formSaving={saving.isPending} onDiscard={reset} />
      {discard ? (
        <Dialog
          open
          title="Belegung verwerfen?"
          onRequestClose={() => askDiscard(false)}
          footer={
            <>
              <Button variant="danger" onClick={reset}>
                Entwurf verwerfen
              </Button>
              <Button variant="primary" onClick={() => askDiscard(false)}>
                Weiter prüfen
              </Button>
            </>
          }
        >
          <p>Alle ungespeicherten Änderungen der Module und Kanäle gehen verloren.</p>
        </Dialog>
      ) : null}
    </>
  );
}

function Reconcile({
  base,
  work,
  saved,
  apply,
}: {
  base: Wiring;
  work: Wiring;
  saved: Wiring;
  apply: (updated: Array<ModuleInput>) => void;
}) {
  const [decisions, setDecisions] = useState<Decisions>({});
  const names = new Map([...base.needs, ...saved.needs].map((n) => [n.id, n.name]));
  const result = mergeWiring(base.modules, work.modules, saved.modules, decisions, names);
  const balance = hardwareBalance(saved.needs, result.modules, saved.expiredPoints);
  return (
    <section className="app-eng-stack app-eng-empty" aria-label="Belegung abgleichen">
      <strong role="alert">
        Belegung oder Bedarf geändert · v{base.version} → v{saved.version}
      </strong>
      <p>
        Unabhängige Änderungen bleiben erhalten. Bitte den neuen Stand prüfen. {result.pending}{" "}
        Entscheidungen offen.
      </p>
      {base.sourceKey !== saved.sourceKey ? (
        <p>Der Bedarf aus AP–AS oder eine vorhandene Zuordnung hat sich geändert.</p>
      ) : null}
      <ConflictChoices items={result.conflicts} decisions={decisions} choose={setDecisions} />
      <Overview balance={balance} />
      <div>
        <Button
          variant="primary"
          disabled={result.pending > 0}
          onClick={() => apply(result.modules)}
        >
          Abgleich in Entwurf übernehmen
        </Button>
      </div>
    </section>
  );
}
