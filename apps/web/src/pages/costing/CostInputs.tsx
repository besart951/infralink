import { CommercialField as Field } from "./CommercialForm.tsx";
import { useState } from "react";
import { articleName, unitLabels, priceKey } from "@infralink/domain";
import type { PriceBook, MaterialTotal } from "@infralink/domain";
import { Button, Toggle } from "../../design-system/index.ts";
import { MaterialPicker } from "../materials/MaterialPicker.tsx";
import { Entries, NumberField, replaceRow } from "./cost-shared.tsx";
import type { Form } from "./cost-form.ts";
import { chf } from "./cost-output.ts";
type Props = { form: Form; update: (d: Partial<Form>) => void };
export function BudgetInputs({ form, update }: Props) {
  const { amounts } = form;
  return (
    <div className="app-eng-stack">
      <p>
        Ein leerer Betrag bleibt offen und verhindert die Freigabe. Für kostenlose Leistungen 0
        eintragen.
      </p>
      <Entries
        title="Pauschalen"
        rows={amounts}
        identify={(r) => r.id}
        describe={(r) => r.label}
        add={
          amounts.length < 500
            ? {
                label: "Pauschale hinzufügen",
                action: () =>
                  update({
                    amounts: [...amounts, { id: crypto.randomUUID(), price: "", label: "" }],
                  }),
              }
            : undefined
        }
      >
        {(row, i) => (
          <fieldset className="app-eng-fields">
            <legend>Pauschale {i + 1}</legend>
            <Field
              label="Leistung"
              name="label"
              value={row.label}
              required
              maxLength={150}
              onChange={(e) =>
                update({ amounts: replaceRow(amounts, i, { label: e.target.value }) })
              }
            />
            <NumberField
              name="price"
              label="Betrag CHF"
              placeholder="Offen"
              value={row.price}
              update={(price) => update({ amounts: replaceRow(amounts, i, { price }) })}
            />
            <Button
              aria-label={"Pauschale " + (i + 1) + " entfernen"}
              onClick={() => update({ amounts: amounts.filter((a) => a.id !== row.id) })}
            >
              Entfernen
            </Button>
          </fieldset>
        )}
      </Entries>
    </div>
  );
}
type DetailProps = Props & { book: PriceBook; totals: Array<MaterialTotal> };
export function MaterialInputs({ form, update, book, totals }: DetailProps) {
  const [selection, select] = useState("");
  const { prices } = form;
  const selected = new Set(prices.map((p) => p.articleId));
  const lookup = new Map(totals.map((t) => [t.article.id, t.article]));
  const list = new Map(book.prices.map((p) => [priceKey(p.reference, p.unit), p]));
  const label = (id: string) => {
    const a = lookup.get(id);
    if (!a) {
      return "Artikel fehlt";
    }
    const def = a.definition,
      price = list.get(priceKey(def.priceReference, def.unit));
    return (
      articleName(a) +
      " · " +
      (price
        ? chf(price.cents) + " / " + def.unit + " · " + price.discount / 100 + " % Rabatt"
        : "Preis offen")
    );
  };
  const available = totals
    .filter(
      (t) =>
        !selected.has(t.article.id) &&
        (t.manual + t.confirmed > 0 || (form.includeEstimates && t.estimated > 0)),
    )
    .map((t) => ({ value: t.article.id, label: label(t.article.id) }));
  const hasQuantity = available.some((a) => a.value === selection);
  return (
    <div className="app-eng-stack">
      <Toggle
        label="Schätzmengen einrechnen"
        name="estimated"
        checked={form.includeEstimates}
        onChange={(e) => update({ includeEstimates: e.target.checked })}
      />
      <p>
        Bestätigte und manuelle Mengen sind enthalten. Für einen Projektpreis die Angabe und den
        Grund ergänzen. Ein leerer Rabatt übernimmt den Listenrabatt, ohne Listenpreis gilt dann 0
        %.
      </p>
      {available.length ? (
        <div className="app-eng-fields">
          <MaterialPicker
            label="Artikel"
            value={hasQuantity ? selection : ""}
            select={select}
            options={available}
            placeholder="Projektpreis wählen"
          />
          <Button
            disabled={!hasQuantity}
            onClick={() => {
              update({
                prices: [{ articleId: selection, price: "", discount: "", reason: "" }, ...prices],
              });
              select("");
            }}
          >
            Projektpreis ergänzen
          </Button>
        </div>
      ) : null}
      {prices.length ? (
        <Entries
          title="Projektpreise"
          rows={prices}
          identify={(p) => p.articleId}
          describe={(p) => label(p.articleId)}
        >
          {(p, i) => {
            const patch = (v: Partial<typeof p>) => update({ prices: replaceRow(prices, i, v) });
            return (
              <fieldset className="app-eng-fields">
                <legend>
                  {i + 1} · {label(p.articleId)}
                </legend>
                <NumberField
                  name="price"
                  label="Projektpreis CHF"
                  value={p.price}
                  placeholder="Liste"
                  update={(price) => patch({ price })}
                />
                <NumberField
                  name="discount"
                  label="Projektrabatt %"
                  value={p.discount}
                  placeholder="Liste"
                  update={(discount) => patch({ discount })}
                />
                <Field
                  name="reason"
                  label="Grund für Projektpreis"
                  value={p.reason}
                  required
                  maxLength={500}
                  onChange={(e) => patch({ reason: e.target.value })}
                />
                <Button
                  aria-label={"Projektpreis " + (i + 1) + " entfernen"}
                  onClick={() =>
                    update({ prices: prices.filter((r) => r.articleId !== p.articleId) })
                  }
                >
                  Entfernen
                </Button>
              </fieldset>
            );
          }}
        </Entries>
      ) : null}
    </div>
  );
}
export function LaborInputs({ form, update, book }: Props & { book: PriceBook }) {
  const [choice, choose] = useState("");
  const { work } = form;
  const chosen = new Set(work.map((a) => a.name));
  const list = new Map(book.activities.map((a) => [a.name, a]));
  const options = book.activities
    .filter((a) => !chosen.has(a.name))
    .map((a) => ({
      value: a.name,
      label:
        a.name +
        " · " +
        a.minutes +
        " min pro " +
        unitLabels[a.basis] +
        " · " +
        chf(a.hourly) +
        "/h",
    }));
  const available = options.some((o) => o.value === choice);
  return (
    <div className="app-eng-stack">
      {options.length ? (
        <div className="app-eng-fields">
          <MaterialPicker
            label="Tätigkeit"
            placeholder="Leistung auswählen"
            options={options}
            value={available ? choice : ""}
            select={choose}
          />
          <Button
            disabled={!available}
            onClick={() => {
              update({
                work: [{ name: choice, minutes: "", hourly: "", count: "", reason: "" }, ...work],
              });
              choose("");
            }}
          >
            Tätigkeit einrechnen
          </Button>
        </div>
      ) : null}
      {work.length ? (
        <>
          <p>
            Leere Felder übernehmen die Projektmengen und Listenansätze. Abweichungen bitte
            begründen.
          </p>
          <Entries
            title="Eingerechnete Leistungen"
            rows={work}
            identify={(a) => a.name}
            describe={(a) => a.name}
          >
            {(a, i) => {
              const origin = list.get(a.name);
              const patch = (v: Partial<typeof a>) => update({ work: replaceRow(work, i, v) });
              return (
                <fieldset className="app-eng-fields">
                  <legend>
                    {a.name} ·{" "}
                    {origin
                      ? form.counts[origin.basis] +
                        " × " +
                        origin.minutes +
                        " min je " +
                        unitLabels[origin.basis] +
                        " · " +
                        chf(origin.hourly) +
                        "/h"
                      : "Tätigkeit fehlt"}
                  </legend>
                  <NumberField
                    name="count"
                    label="Anzahl"
                    integer
                    value={a.count}
                    placeholder={origin ? String(form.counts[origin.basis]) : ""}
                    update={(count) => patch({ count })}
                  />
                  <NumberField
                    name="minutes"
                    label="Minuten je Einheit"
                    integer
                    value={a.minutes}
                    placeholder={String(origin?.minutes ?? "")}
                    update={(minutes) => patch({ minutes })}
                  />
                  <NumberField
                    name="hourly"
                    label="CHF pro Stunde"
                    value={a.hourly}
                    placeholder={
                      origin && origin.hourly !== null ? (origin.hourly / 100).toFixed(2) : "Offen"
                    }
                    update={(hourly) => patch({ hourly })}
                  />
                  <Field
                    label="Grund für Abweichung"
                    name="reason"
                    value={a.reason}
                    required={Boolean(a.minutes || a.hourly || a.count)}
                    maxLength={500}
                    onChange={(e) => patch({ reason: e.target.value })}
                  />
                  <Button
                    aria-label={"Tätigkeit " + a.name + " entfernen"}
                    onClick={() => update({ work: work.filter((r) => r.name !== a.name) })}
                  >
                    Entfernen
                  </Button>
                </fieldset>
              );
            }}
          </Entries>
        </>
      ) : (
        <p>Keine Arbeitszeit eingerechnet.</p>
      )}
    </div>
  );
}
