import type { paths } from "@infralink/api-client";
import { formatIwsSegment, parseB5Iws } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { structureKey } from "../api/structure-queries.ts";
import { Button, Dialog, Field, SearchInput, Tag, Toggle } from "../design-system/index.ts";
import { useNotify } from "../feedback/toaster.tsx";

type Code = paths["/iws-codes"]["get"]["responses"][200]["content"]["application/json"][number];
type Ref = Pick<Code, "id" | "letter" | "number">;
type Codes = ReadonlyArray<Ref>;
function label(code: Ref) {
  return code.letter + code.number;
}
function segment(code: Pick<Ref, "letter" | "number">) {
  const part = formatIwsSegment(code);
  return part.ok ? part.value : "";
}
function matches(code: Ref, filter: string) {
  const q = filter.trim().toUpperCase();
  return label(code).includes(q) || segment(code).includes(q);
}

/** FA-201: Nur eine eindeutige Zuordnung darf vorausgewählt werden. null steht für ausdrücklich ohne IWS. */
export function chosenIws(
  codes: Codes,
  value: string | null | undefined,
): string | null | undefined {
  if (value === null) {
    return null;
  }
  if (value !== undefined) {
    return codes.some((code) => code.id === value) ? value : undefined;
  }
  return codes.length > 1 ? undefined : (codes[0]?.id ?? null);
}

export function IwsSelection({
  codes,
  selected,
  onChange,
}: {
  readonly codes: Codes;
  readonly selected: ReadonlySet<string>;
  readonly onChange: (next: ReadonlySet<string>) => void;
}) {
  const [filter, setFilter] = useState("");
  const visible = codes.filter((code) => matches(code, filter));
  return (
    <fieldset className="app-fieldset">
      <legend className="il-panel-label">IWS-Codes</legend>
      <SearchInput
        label="IWS-Codes der Gruppe filtern"
        placeholder="B15 oder B015 …"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <span className="il-field-hint" role="status">
        {selected.size} ausgewählt · {visible.length} von {codes.length} sichtbar
      </span>
      <div className="app-iws-options">
        {visible.map((code) => (
          <label key={code.id} className="app-toggle-row">
            <Toggle
              label={"IWS " + label(code)}
              checked={selected.has(code.id)}
              onChange={(event) => {
                const next = new Set(selected);
                if (event.target.checked) {
                  next.add(code.id);
                } else {
                  next.delete(code.id);
                }
                onChange(next);
              }}
            />
            <span className="il-mono">{label(code)}</span>
          </label>
        ))}
        {!visible.length ? <span className="il-field-hint">Kein Treffer</span> : null}
      </div>
    </fieldset>
  );
}

export function IwsDirectory({
  codes,
  tenantId,
  owner,
}: {
  readonly codes: ReadonlyArray<Code>;
  readonly tenantId: string;
  readonly owner: boolean;
}) {
  const [filter, setFilter] = useState("");
  const [target, setTarget] = useState<string>();
  const current = codes.find((code) => code.id === target);
  const visible = codes.filter((code) => matches(code, filter));
  return (
    <>
      <div className="app-section-head">
        <h2 className="il-panel-label">IWS-Codes</h2>
        {owner ? (
          <Button icon="plus" onClick={() => setTarget("new")}>
            IWS-Code
          </Button>
        ) : null}
      </div>
      {codes.length ? (
        <div className="app-form">
          <SearchInput
            label="IWS-Code suchen"
            placeholder="B15 oder B015 …"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          <div className="app-tags">
            {visible.map((code) =>
              owner ? (
                <Button
                  key={code.id}
                  size="sm"
                  aria-label={"IWS-Code " + label(code) + " korrigieren"}
                  onClick={() => setTarget(code.id)}
                >
                  <span className="il-mono">{label(code)}</span>
                </Button>
              ) : (
                <Tag key={code.id} variant="code">
                  {label(code)}
                </Tag>
              ),
            )}
          </div>
          <span className="il-field-hint" role="status">
            {visible.length === 0
              ? "Kein Treffer"
              : owner
                ? "Code auswählen, um die Auswirkungen einer Korrektur zu prüfen."
                : visible.length + " IWS-Codes"}
          </span>
        </div>
      ) : (
        <p>Noch keine IWS-Codes.</p>
      )}
      {owner && (target === "new" || current) ? (
        <IwsDialog tenantId={tenantId} current={current} onClose={() => setTarget(undefined)} />
      ) : null}
    </>
  );
}

/** Eine Korrektur gilt in allen Gebäudegruppen. Die Zuordnung zu nur einem Schrank bleibt ein eigener Vorgang. */
export function IwsDialog({
  tenantId,
  current,
  onClose,
}: {
  readonly tenantId: string;
  readonly current: Code | undefined;
  readonly onClose: () => void;
}) {
  const client = useQueryClient();
  const notify = useNotify();
  const form = useId();
  const [initial] = useState(current);
  const [value, setValue] = useState(initial ? label(initial) : "");
  const [error, setError] = useState<string>();
  const parsed = parseB5Iws(value.trim().toUpperCase().replaceAll(/\s+/g, ""));
  const code = parsed && parsed.number > 0 ? parsed : undefined;
  const header = tenantHeader(tenantId);
  const impact = useQuery({
    queryKey: [...structureKey(tenantId), "iws-impact", initial?.id],
    enabled: initial !== undefined,
    queryFn: async () =>
      unwrap(
        await api.GET("/iws-codes/{id}/impact", {
          params: { header, path: { id: initial?.id ?? "" } },
        }),
      ),
  });
  const counts = impact.data;
  const conflict =
    initial &&
    (initial.version !== current?.version || (counts && counts.version !== initial.version));
  const warning = conflict
    ? "Der IWS-Code wurde inzwischen geändert. Bitte erneut öffnen."
    : counts?.locked
      ? `${counts.locked} SPS gesperrt. Die Korrektur ist erst möglich, wenn alle betroffenen SPS bearbeitbar sind.`
      : undefined;
  const save = useMutation({
    mutationFn: async (body: { letter: string; number: number }) => {
      if (!initial) {
        const iwsCode = unwrap(await api.POST("/iws-codes", { params: { header }, body }));
        return { iwsCode, renamed: 0, skipped: [] };
      }
      return unwrap(
        await api.PATCH("/iws-codes/{id}", {
          params: { header, path: { id: initial.id } },
          body: { ...body, version: initial.version },
        }),
      );
    },
    onSuccess: async (result) => {
      await client.invalidateQueries({ queryKey: structureKey(tenantId) });
      if (result.skipped.length > 0) {
        return;
      }
      const note = initial
        ? `korrigiert · ${result.renamed} ${result.renamed === 1 ? "Objektname" : "Objektnamen"} angepasst`
        : "angelegt";
      notify(`IWS-Code ${label(result.iwsCode)} ${note}`, "ok");
      onClose();
    },
    onError: (failure) => {
      setError(problemOf(failure)?.message ?? "Speichern fehlgeschlagen. Bitte erneut versuchen.");
      if (initial) {
        void impact.refetch();
      }
    },
  });
  const disabled =
    save.isPending ||
    !code ||
    !!warning ||
    (!!initial && (!counts || impact.isError || segment(initial) === segment(code)));
  if (save.isSuccess && save.data.skipped.length > 0) {
    return (
      <Dialog
        open
        title="IWS-Code korrigiert"
        onClose={onClose}
        footer={<Button onClick={onClose}>Schliessen</Button>}
      >
        <p>
          {save.data.renamed} {save.data.renamed === 1 ? "Objektname" : "Objektnamen"} angepasst.
          Diese Namen entsprechen nicht dem Schema und blieben unverändert (PR-02).
        </p>
        <ul>
          {save.data.skipped.map((name, index) => (
            <li className="il-mono" key={name + index}>
              {name}
            </li>
          ))}
        </ul>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      title={initial ? `IWS-Code ${label(initial)} korrigieren` : "IWS-Code anlegen"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Abbrechen
          </Button>
          <Button type="submit" variant="primary" form={form} disabled={disabled}>
            {initial ? "Korrigieren" : "Anlegen"}
          </Button>
        </>
      }
    >
      <form
        id={form}
        className="app-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled && code) {
            save.mutate(code);
          }
        }}
      >
        <p role="alert" className="il-field-error app-form-alert">
          {warning ?? error ?? ""}
        </p>
        <Field
          label="IWS-Code"
          hint="Buchstabe und Nummer 1–999, z. B. B15 (im Namen B015)."
          mono
          required
          maxLength={5}
          value={value}
          error={
            value !== "" && !code
              ? "Einen Buchstaben und eine Nummer von 1 bis 999 eingeben."
              : undefined
          }
          onChange={(event) => {
            setValue(event.target.value);
            setError(undefined);
          }}
        />
        {initial ? (
          <div className="app-form">
            {code ? (
              <output className="il-mono">
                {segment(initial)} → {segment(code)}
              </output>
            ) : null}
            {impact.isError ? (
              <Button type="button" onClick={() => void impact.refetch()}>
                Auswirkungen erneut prüfen
              </Button>
            ) : counts ? (
              <strong>
                {counts.cabinets} {counts.cabinets === 1 ? "Schaltschrank" : "Schaltschränke"} ·{" "}
                {counts.controllers} SPS · {counts.objects}{" "}
                {counts.objects === 1 ? "Objekt" : "Objekte"}
              </strong>
            ) : (
              <span role="status">Auswirkungen werden geprüft …</span>
            )}
            <span>
              Diese Korrektur ändert den Code in allen zugeordneten Gebäudegruppen und die
              abhängigen Objektnamen. Für einen einzelnen Schaltschrank dessen IWS-Zuordnung
              bearbeiten.
            </span>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}
