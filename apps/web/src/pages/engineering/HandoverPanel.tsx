import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { err, ok } from "@infralink/domain";
import type { SheetSelection } from "./SheetView.tsx";
import type { HandoverSheet } from "@infralink/domain";
import { handoverQuery, handoverKey, saveHandover } from "../../api/handover-queries.ts";
import type { Handover, FrozenHandover } from "../../api/handover-queries.ts";
import type { ControllerScope } from "../../api/hardware-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, EmptyState, Field, Tag } from "../../design-system/index.ts";
import { downloadBlob } from "../../exports/download.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { SheetView } from "./SheetView.tsx";

type Project = NonNullable<Handover["project"]>;
type Source = Handover & { project: Project };
type ArchiveEntry = Handover["history"][number];
const option = (entry: ArchiveEntry) => ({ value: entry.id, label: title(entry) });
function title(entry: ArchiveEntry) {
  return (
    "v" +
    entry.version +
    " · " +
    entry.name +
    " · " +
    entry.projectName +
    (entry.revisionNumber === null ? " · Prüfstand" : " · SPS-Revision")
  );
}
function content(
  view: Handover,
  selected: ArchiveEntry | undefined,
  base: ArchiveEntry | undefined,
  filter = "",
) {
  const project = selected?.projectName ?? view.project?.name ?? "Ohne Projekt";
  const controller = selected?.controllerName ?? view.project?.controllerName ?? "Offen";
  const name = selected?.name ?? "Arbeitsstand";
  const rows = [
    ["Projekt", project],
    ["SPS", controller],
    ["Bezeichnung", name],
    ["Übergabe", selected ? "v" + selected.version : "Vorschau"],
    [
      "Art",
      !selected
        ? "Aktueller Arbeitsstand"
        : selected.revisionNumber === null
          ? "Prüfstand"
          : "SPS-Revision",
    ],
    ["Zeitpunkt UTC", selected?.savedAt ?? "Laufender Stand"],
    ["Vergleich mit", base ? "v" + base.version + " · " + base.name : "–"],
    ["Unbekannte Angaben", "Offen"],
    ["Planangaben", "Gerätebezogene Hinweise aus bestätigten Verknüpfungen"],
    ["Bereiche", "Alarmgrenzen aus AN sind keine Messbereiche."],
    ["Verwendung", "Prüfausgabe ohne Herstellerschnittstelle. B5 und EDE sind separate Dateien."],
  ];
  const cover: HandoverSheet = {
    name: "Übergabe",
    columns: ["Angabe", "Wert"],
    rows: rows.map(([label = "", v = ""]) => ({ id: label, label, values: [label, v] })),
  };
  const needle = filter.trim().toLocaleLowerCase("de-CH");
  const visible = needle
    ? cover.rows.filter((r) =>
        r.values.some((v) => String(v).toLocaleLowerCase("de-CH").includes(needle)),
      )
    : cover.rows;
  return [
    { ...cover, count: cover.rows.length, matches: visible.length, offset: 0, rows: visible },
    ...view.sheets,
  ];
}

const overview = { tab: "Feldgeräte", q: "", offset: 0 };
type Action = { target?: string; before?: string };
type Props = { scope: ControllerScope; view: Source };
export function HandoverPanel({ scope }: { scope: ControllerScope }) {
  const [state, change] = useState<Action>({});
  const [selection, browse] = useState<SheetSelection>(overview);
  const [notice, tell] = useState("");
  const query = useQuery({
    ...handoverQuery(scope, { ...state, ...selection }),
    placeholderData: (last, old) =>
      old?.queryKey[5] === state.target && old?.queryKey[6] === state.before ? last : undefined,
  });
  const data = query.data;
  const target = data?.history.find((h) => h.id === state.target);
  const before = data?.history.find((h) => h.id === state.before);
  const client = useQueryClient();
  const download = useMutation({
    mutationFn: async (format: "xlsx" | "zip") => {
      const fresh = await client.fetchQuery(handoverQuery(scope, { ...state, file: true }));
      if (
        !data ||
        fresh.project?.id !== data.project?.id ||
        fresh.fingerprint !== data.fingerprint
      ) {
        await client.invalidateQueries({ queryKey: handoverKey(scope.tenantId) });
        return err("Stand geändert. Prüfen Sie die aktuelle Vorschau.");
      }
      const { stableWorkbook, csvBundle } = await import("../../exports/tabular.ts");
      const file = content(fresh, target, before).map(({ name, columns, rows }) => ({
        name,
        columns,
        rows: rows.map((r) => r.values.map((value) => value ?? "Offen")),
      }));
      const bytes = format === "xlsx" ? await stableWorkbook(file) : csvBundle(file);
      const type =
        format === "xlsx"
          ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          : "application/zip";
      const label =
        (target?.controllerName ?? fresh.project?.controllerName) +
        "-" +
        (target ? "v" + target.version : "Vorschau") +
        (before ? "-ab-v" + before.version : "");
      downloadBlob(new Blob([new Uint8Array(bytes)], { type }), "SPS-" + label + "." + format);
      return ok(true);
    },
    onError: () => client.invalidateQueries({ queryKey: handoverKey(scope.tenantId) }),
  });
  function choose(value: Action, msg = "") {
    change(value);
    browse(value.before ? { tab: "Änderungen", q: "", offset: 0 } : overview);
    tell(msg);
    download.reset();
  }
  if (query.isError) {
    return (
      <>
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
        {state.target || state.before ? (
          <Button onClick={() => choose({})}>Zur aktuellen Übersicht</Button>
        ) : null}
      </>
    );
  }
  if (!data) {
    return <p role="status">Übergabe wird geladen …</p>;
  }
  const { history, project } = data;
  if (!project && !history.length) {
    return <EmptyState title="Kein offenes Projekt" text="Die SPS hat noch keine Übergaben." />;
  }

  const available = Boolean(target || project);
  const locked = !available || download.isPending || query.isPlaceholderData;
  const capture = !!project && !target && data.canSave;
  return (
    <>
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>{target?.projectName ?? project?.name ?? "Archiv"}</strong>
          <Tag>
            {target
              ? target.name + " · v" + target.version
              : project
                ? "Arbeitsstand"
                : "Ohne offenes Projekt"}
          </Tag>
        </div>
        {available ? (
          <div className="app-eng-actions">
            <Button
              variant={capture ? "secondary" : "primary"}
              disabled={locked}
              onClick={() => download.mutate("xlsx")}
            >
              Excel herunterladen
            </Button>
            <Button disabled={locked} onClick={() => download.mutate("zip")}>
              CSV-Paket herunterladen
            </Button>
          </div>
        ) : null}
      </div>
      <p>
        Prüfausgabe je SPS. Fehlende Angaben erscheinen als «Offen». B5 und EDE bleiben separate
        Ausgaben.
      </p>
      {history.length ? (
        <div className="app-eng-fields">
          <Field
            label="Übergabe öffnen"
            value={target?.id ?? ""}
            options={[
              { label: project ? "Aktueller Arbeitsstand" : "Gesicherten Stand wählen", value: "" },
              ...history.map(option),
            ]}
            onChange={(e) => choose(e.target.value ? { target: e.target.value } : {})}
          />
          {available && history.length > Number(Boolean(target)) ? (
            <Field
              label="Vergleichen mit"
              value={before?.id ?? ""}
              options={[
                { label: "Kein Vergleich", value: "" },
                ...history.filter((h) => h.id !== target?.id).map(option),
              ]}
              onChange={(e) => {
                const next: Action = {};
                if (target) {
                  next.target = target.id;
                }
                if (e.target.value) {
                  next.before = e.target.value;
                }
                choose(next);
              }}
            />
          ) : null}
        </div>
      ) : null}
      {target ? (
        <p>
          {new Date(target.savedAt).toLocaleString("de-CH")} · {target.by} ·{" "}
          {target.revisionNumber === null ? "Gesicherter Prüfstand" : "Gesicherte SPS-Revision"}
        </p>
      ) : capture && project ? (
        <Capture
          key={project.id}
          view={{ ...data, project }}
          scope={scope}
          saved={(row) => choose({ target: row.id }, "Übergabe v" + row.version + " festgehalten.")}
        />
      ) : null}
      {download.isError ? (
        <p className="il-field-error" role="alert">
          {problemOf(download.error)?.message ??
            "Ausgabe nicht verfügbar. Stand prüfen und erneut versuchen."}
        </p>
      ) : null}
      {download.data && !download.data.ok ? <p role="alert">{download.data.error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {available ? (
        <SheetView
          sheets={content(data, target, before, selection.q)}
          selection={selection}
          browse={browse}
          waiting={query.isPlaceholderData}
        />
      ) : null}
    </>
  );
}

function Capture({ view, scope, saved }: Props & { saved: (item: FrozenHandover) => void }) {
  const [draft, edit] = useState({ name: "", fingerprint: view.fingerprint });
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      saveHandover(scope, {
        name: draft.name.trim(),
        version: view.version,
        projectId: view.project.id,
        fingerprint: draft.fingerprint,
      }),
    onSuccess: async (row) => {
      await client.invalidateQueries({ queryKey: handoverKey(scope.tenantId) });
      saved(row);
    },
    onError: () => client.invalidateQueries({ queryKey: handoverKey(scope.tenantId) }),
  });
  const stale = draft.name !== "" && draft.fingerprint !== view.fingerprint;
  return (
    <div className="app-eng-stack">
      <div className="app-eng-fields">
        <Field
          label="Prüfstand benennen"
          value={draft.name}
          dirty={!!draft.name}
          maxLength={120}
          placeholder="z. B. Prüfung vor Montage"
          onChange={(e) => {
            save.reset();
            edit({
              name: e.target.value,
              fingerprint: draft.name ? draft.fingerprint : view.fingerprint,
            });
          }}
        />
        <Button
          variant="primary"
          disabled={!draft.name.trim() || save.isPending || stale}
          onClick={() => save.mutate()}
        >
          Prüfstand festhalten
        </Button>
      </div>
      {stale ? (
        <div className="app-eng-actions">
          <p role="alert">Daten geändert. Prüfen Sie die neue Vorschau.</p>
          <Button
            onClick={() => {
              edit({ ...draft, fingerprint: view.fingerprint });
              save.reset();
            }}
          >
            Aktuellen Stand bestätigen
          </Button>
        </div>
      ) : null}
      {!stale && save.isError ? (
        <p className="il-field-error" role="alert">
          {problemOf(save.error)?.message ?? "Speichern fehlgeschlagen. Bitte erneut versuchen."}
        </p>
      ) : null}
    </div>
  );
}
