import { CommercialField as Field, CommercialForm } from "./CommercialForm.tsx";
import type { FieldProblem } from "./cost-form.ts";
import { ConflictingEstimate } from "./CostConflict.tsx";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { calculateCost, COST_BASES } from "@infralink/domain";
import { bookQuery, sourceQuery, saveCost } from "../../api/cost-queries.ts";
import type { Estimate, SaveCost } from "../../api/cost-queries.ts";
import { Button, DraftStatus, Tag } from "../../design-system/index.ts";
import { CostSheets } from "./CostSheets.tsx";
import { Cancel, Failure, NumberField, VersionPicker } from "./cost-shared.tsx";
import type { WorkArea } from "./cost-shared.tsx";
import { BudgetInputs, LaborInputs, MaterialInputs } from "./CostInputs.tsx";
import { parseDraft } from "./cost-form.ts";
import type { Form } from "./cost-form.ts";
import { resultSheets } from "./cost-output.ts";
import { CostTotals } from "./CostTotals.tsx";
function countLabel(c: Form["counts"]) {
  return (
    c.device +
    (c.device === 1 ? " Feldgerät" : " Feldgeräte") +
    " · " +
    c.point +
    (c.point === 1 ? " BACnet-Objekt" : " BACnet-Objekte") +
    " · " +
    c.function +
    (c.function === 1 ? " Funktion" : " Funktionen")
  );
}
export function EstimateEditor({
  area,
  initial,
  version,
  stop,
  saved,
}: {
  area: WorkArea;
  initial: Form;
  version: number;
  stop: () => void;
  saved: (estimate: Estimate) => void;
}) {
  const { scope, data, refresh, verify } = area;
  const [baseline, replaceBase] = useState(initial);
  const [form, set] = useState(initial),
    [base, accept] = useState(version);
  const [problem, show] = useState<FieldProblem>();
  const update = (next: Partial<Form>) => {
    set({ ...form, ...next });
    show(undefined);
  };
  const material = data.materials.find((m) => m.id === form.materialId);
  const src = useQuery(sourceQuery(scope, material?.version ?? 0));
  const prices = useQuery(bookQuery(scope, form.bookId));
  const book = prices.isError ? undefined : prices.data?.definition;
  const totals = src.isError ? undefined : src.data?.totals;
  const detail = form.mode === "detail";
  const latest = data.estimates[0]?.version ?? 0;
  const counts = data.counts;
  const changed = detail && counts && COST_BASES.some((k) => form.counts[k] !== counts[k]);
  const conflict = changed || latest !== base;
  const save = useMutation({
    gcTime: 0,
    mutationFn: async (payload: Omit<SaveCost, "firmId">) => {
      await verify();
      return saveCost(scope, payload);
    },
    onSuccess: async (result) => {
      await refresh();
      saved(result);
    },
    onError: refresh,
  });
  const check = parseDraft(form);
  const basis = book && totals ? { book, totals, counts: form.counts } : null;
  const preview = check.ok && (!detail || basis) ? calculateCost(check.value.input, basis) : null;
  const ready = !conflict && data.canWrite && !save.isPending;
  return (
    <div className="app-eng-stack">
      <div className="app-eng-heading">
        <div className="app-eng-actions">
          <strong>
            {detail ? "Detailkalkulation" : "Budget"} · v{base + 1}
          </strong>
          <Tag>Entwurf</Tag>
          <DraftStatus dirty saving={save.isPending} />
        </div>
        <Cancel reset={stop} busy={save.isPending} />
      </div>
      {latest !== base && data.estimates[0] ? (
        <ConflictingEstimate
          key={latest}
          base={baseline}
          mine={form}
          version={latest}
          scope={scope}
          id={data.estimates[0].id}
          apply={(next, origin) => {
            save.reset();
            replaceBase(origin);
            accept(latest);
            update(next);
          }}
        />
      ) : null}
      {changed && counts ? (
        <div className="app-eng-stack app-eng-empty">
          <strong role="alert">
            Projektmengen geändert. Der Entwurf enthält noch die früheren Mengen.
          </strong>
          <p>Neu · {countLabel(counts)}</p>
          <div>
            <Button onClick={() => update({ counts })}>
              Aktuelle Mengen übernehmen und neu rechnen
            </Button>
          </div>
        </div>
      ) : null}
      <CommercialForm
        problem={problem}
        origin={baseline}
        className="app-eng-stack"
        method="post"
        autoComplete="off"
        aria-label="Kalkulationsentwurf"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) {
            return;
          }
          if (!check.ok) {
            show(check.error);
            return;
          }
          if (!preview?.lines.length) {
            show({
              row: "",
              name: "",
              message:
                "Mindestens eine Position mit Menge oder Pauschale erfassen und die Grundlage prüfen.",
            });
            return;
          }
          save.mutate({ ...check.value, version: base });
        }}
      >
        <fieldset className="app-eng-stack" disabled={save.isPending || !data.canWrite}>
          <legend>Grundlage</legend>
          <div className="app-cost-grid">
            <Field
              label="Bezeichnung"
              name="name"
              value={form.name}
              maxLength={150}
              required
              onChange={(e) => update({ name: e.target.value })}
            />
            <Field
              label="Stichtag"
              name="date"
              type="date"
              required
              value={form.date}
              onChange={(e) => update({ date: e.target.value })}
            />
            {detail ? (
              <>
                <VersionPicker
                  label="Materialstand"
                  dirty={form.materialId !== baseline.materialId}
                  rows={data.materials}
                  value={form.materialId}
                  required
                  select={(materialId) => update({ materialId })}
                />
                <VersionPicker
                  label="Preisliste"
                  dirty={form.bookId !== baseline.bookId}
                  rows={data.books.map((b) => ({
                    ...b,
                    name: b.name + " · " + b.validFrom + " – " + b.validUntil,
                  }))}
                  value={form.bookId}
                  required
                  select={(bookId) => update({ bookId })}
                />
              </>
            ) : null}
          </div>
          {detail ? (
            <>
              <Failure error={prices.error} />
              <Failure error={src.error} />
              {basis && book && totals ? (
                <>
                  <p>
                    Quelle · {book.source} · {countLabel(form.counts)}
                  </p>
                  <MaterialInputs
                    key={form.materialId}
                    form={form}
                    update={update}
                    book={book}
                    totals={totals}
                  />
                  <LaborInputs key={form.bookId} form={form} update={update} book={book} />
                </>
              ) : null}
            </>
          ) : (
            <BudgetInputs form={form} update={update} />
          )}
          <fieldset className="app-eng-fields">
            <legend>Verkaufspreis</legend>
            <NumberField
              name="markup"
              label="Zuschlag %"
              value={form.markup}
              required
              update={(markup) => update({ markup })}
            />
            <NumberField
              name="reserve"
              label="Reserve %"
              value={form.reserve}
              required
              update={(reserve) => update({ reserve })}
            />
            <NumberField
              name="margin"
              label="Zielmarge %"
              value={form.margin}
              required
              update={(margin) => update({ margin })}
            />
          </fieldset>
          <p>
            Zuschlag auf die Kosten, Reserve auf Kosten inklusive Zuschlag. Die Zielmarge ist der
            Anteil am Verkaufspreis. Alle Beträge in CHF ohne Steuerberechnung.
          </p>
        </fieldset>
        {preview ? <CostTotals result={preview} /> : null}

        <Failure error={save.error} />
        <div className="app-eng-actions">
          <Button type="submit" variant="primary" disabled={!ready}>
            Alle speichern
          </Button>
          <span>
            {preview?.open.length
              ? "Offene Positionen bleiben intern. Freigabe gesperrt."
              : "Speichert einen neuen firmeninternen Stand."}
          </span>
        </div>
      </CommercialForm>
      {preview ? <CostSheets sheets={resultSheets(preview)} /> : null}
    </div>
  );
}
