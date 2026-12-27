import { ImportReport, importDraft } from "./ImportReport.tsx";
import type { PriceImport } from "./ImportReport.tsx";
import { CommercialField as Field, CommercialForm } from "./CommercialForm.tsx";
import type { FieldProblem } from "./cost-form.ts";
import { ConflictingBook } from "./CostConflict.tsx";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { COST_BASES, unitLabels, priceBookSheets } from "@infralink/domain";
import type { PriceBook } from "@infralink/domain";
import { bookQuery, loadBook, previewBook, publishBook } from "../../api/cost-queries.ts";
import { Button, Dialog, DraftStatus, Tag } from "../../design-system/index.ts";
import { CostSheets } from "./CostSheets.tsx";
import {
  Cancel,
  Entries,
  Failure,
  NumberField,
  VersionPicker,
  replaceRow,
} from "./cost-shared.tsx";
import type { WorkArea } from "./cost-shared.tsx";
import { editBook, parseBook } from "./cost-form.ts";
import type { BookForm } from "./cost-form.ts";
import { stamp, workbook } from "./cost-output.ts";
const empty: PriceBook = {
  name: "",
  source: "",
  validFrom: "",
  validUntil: "",
  activities: [],
  prices: [],
};
function BookInputs({ form, update }: { form: BookForm; update: (value: BookForm) => void }) {
  const { prices, activities } = form;
  return (
    <>
      <div className="app-cost-grid">
        <Field
          name="name"
          label="Listenname"
          value={form.name}
          required
          maxLength={150}
          onChange={(e) => update({ ...form, name: e.target.value })}
        />
        <Field
          name="source"
          label="Quelle"
          value={form.source}
          required
          maxLength={500}
          onChange={(e) => update({ ...form, source: e.target.value })}
        />
        <Field
          name="validFrom"
          label="Gültig ab"
          type="date"
          required
          value={form.validFrom}
          onChange={(e) => update({ ...form, validFrom: e.target.value })}
        />
        <Field
          name="validUntil"
          label="Gültig bis"
          type="date"
          min={form.validFrom}
          required
          value={form.validUntil}
          onChange={(e) => update({ ...form, validUntil: e.target.value })}
        />
      </div>
      <Entries
        title="Artikelpreise"
        rows={prices}
        describe={(p) => p.reference + " " + p.unit}
        identify={(p) => p.id}
        add={
          prices.length < 20_000
            ? {
                label: "Preis hinzufügen",
                action: () =>
                  update({
                    ...form,
                    prices: [
                      ...prices,
                      {
                        id: crypto.randomUUID(),
                        reference: "",
                        unit: "",
                        price: "",
                        discount: "0",
                      },
                    ],
                  }),
              }
            : undefined
        }
      >
        {(p, i) => {
          const patch = (v: Partial<typeof p>) =>
            update({ ...form, prices: replaceRow(prices, i, v) });
          return (
            <fieldset className="app-eng-fields">
              <legend>Artikelpreis {i + 1}</legend>
              <Field
                label="Preisreferenz"
                name="reference"
                maxLength={150}
                value={p.reference}
                required
                onChange={(e) => patch({ reference: e.target.value })}
              />
              <Field
                label="Einheit"
                name="unit"
                maxLength={30}
                value={p.unit}
                required
                onChange={(e) => patch({ unit: e.target.value })}
              />
              <NumberField
                name="price"
                label="Preis CHF"
                value={p.price}
                placeholder="Offen"
                update={(price) => patch({ price })}
              />
              <NumberField
                name="discount"
                label="Rabatt %"
                value={p.discount}
                required
                update={(discount) => patch({ discount })}
              />
              <Button
                aria-label={"Artikelpreis " + (i + 1) + " entfernen"}
                onClick={() => update({ ...form, prices: prices.filter((r) => r.id !== p.id) })}
              >
                Entfernen
              </Button>
            </fieldset>
          );
        }}
      </Entries>
      <Entries
        title="Leistungen"
        rows={activities}
        describe={(a) => a.name}
        identify={(a) => a.id}
        add={
          activities.length < 500
            ? {
                label: "Leistung hinzufügen",
                action: () =>
                  update({
                    ...form,
                    activities: [
                      ...activities,
                      {
                        id: crypto.randomUUID(),
                        name: "",
                        basis: "device",
                        minutes: "",
                        hourly: "",
                      },
                    ],
                  }),
              }
            : undefined
        }
      >
        {(a, i) => {
          const patch = (v: Partial<typeof a>) =>
            update({ ...form, activities: replaceRow(activities, i, v) });
          return (
            <fieldset className="app-eng-fields">
              <legend>Leistung {i + 1}</legend>
              <Field
                label="Tätigkeit"
                name="name"
                maxLength={150}
                required
                value={a.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
              <Field
                label="Bezug"
                name="basis"
                value={a.basis}
                required
                options={[
                  { value: "", label: "Bezug auswählen" },
                  ...COST_BASES.map((value) => ({ value, label: unitLabels[value] })),
                ]}
                onChange={(e) => {
                  const basis = COST_BASES.find((b) => b === e.target.value);
                  if (basis) {
                    patch({ basis });
                  }
                }}
              />
              <NumberField
                name="minutes"
                label="Minuten pro Einheit"
                value={a.minutes}
                integer
                required
                update={(minutes) => patch({ minutes })}
              />
              <NumberField
                name="hourly"
                label="CHF pro Stunde"
                value={a.hourly}
                placeholder="Offen"
                update={(hourly) => patch({ hourly })}
              />
              <Button
                aria-label={"Leistung " + (i + 1) + " entfernen"}
                onClick={() =>
                  update({ ...form, activities: activities.filter((r) => r.id !== a.id) })
                }
              >
                Entfernen
              </Button>
            </fieldset>
          );
        }}
      </Entries>
    </>
  );
}
type Draft = {
  imported?: PriceImport;
  initial: BookForm;
  version: number;
  form: BookForm;
  preview: PriceBook | null;
};
export function BookPanel({ area }: { area: WorkArea }) {
  const { data, scope, verify, refresh, tell, edit } = area;
  const latest = data.books[0]?.version ?? 0;
  const [selection, choose] = useState("");
  const selected = selection || data.books[0]?.id || "";
  const [draft, set] = useState<Draft>();
  const [confirm, ask] = useState(false),
    [problem, show] = useState<FieldProblem>();
  const book = useQuery(bookQuery(scope, selected));
  const begin = (def?: PriceBook) => {
    edit(true);
    show(undefined);
    const form = editBook(def);
    set({ initial: form, form, preview: null, version: latest });
  };
  const clear = () => {
    edit(false);
    set(undefined);
    ask(false);
    show(undefined);
  };
  const upload = useMutation({
    gcTime: 0,
    mutationFn: async (file: File) => {
      await verify();
      return previewBook(scope, file);
    },
    onMutate: () => edit(true),
    onSuccess: (result) => {
      const form = importDraft(result);
      show(undefined);
      set({
        initial: form,
        form,
        version: result.version,
        imported: result,
        preview: result.definition,
      });
    },
    onError: () => edit(false),
  });
  const download = useMutation({
    gcTime: 0,
    mutationFn: async (template: boolean) => {
      if (template) {
        return workbook(priceBookSheets(empty), "Preisvorlage");
      }
      await verify();
      const result = await loadBook(scope, selected);
      await workbook(priceBookSheets(result.definition), "Firmenintern-Preise-v" + result.version);
    },
  });
  const save = useMutation({
    gcTime: 0,
    mutationFn: async (value: { version: number; book: PriceBook }) => {
      await verify();
      return publishBook(scope, value.version, value.book);
    },
    onSuccess: async (result) => {
      await refresh();
      choose(result.id);
      clear();
      tell("Firmenliste v" + result.version + " gespeichert.");
    },
    onError: async () => {
      ask(false);
      await refresh();
    },
  });
  if (draft) {
    const { version, form, preview } = draft;
    const conflict = latest !== version;
    return (
      <div className="app-eng-stack">
        <div className="app-eng-heading">
          <strong>
            {preview || draft.imported ? "Vorschau" : "Neue Listenfassung"} · v{version + 1}
          </strong>
          <Cancel busy={save.isPending} reset={clear} />
        </div>
        <DraftStatus dirty saving={save.isPending} />
        {conflict && data.books[0] ? (
          <ConflictingBook
            key={latest}
            base={draft.initial}
            mine={form}
            scope={scope}
            id={data.books[0].id}
            version={latest}
            apply={(value, initial) => {
              save.reset();
              ask(false);
              set({ form: value, initial, version: latest, preview: null });
            }}
          />
        ) : null}
        {draft.imported ? <ImportReport report={draft.imported} /> : null}
        {draft.imported && !preview ? (
          <div>
            <Button
              variant="primary"
              onClick={() => {
                const result = parseBook(form);
                if (!result.ok) {
                  show(result.error);
                }
                set({ ...draft, imported: undefined });
              }}
            >
              Alle Zeilen bearbeiten
            </Button>
          </div>
        ) : preview ? (
          <>
            {!draft.imported ? (
              <>
                <p>
                  {preview.source} · {preview.validFrom} – {preview.validUntil} ·{" "}
                  {preview.prices.length} Artikelpreise · {preview.activities.length} Leistungen
                </p>
                <CostSheets
                  sheets={priceBookSheets(preview)}
                  initial={preview.prices.length ? "Artikelpreise" : "Leistungen"}
                />
              </>
            ) : null}
            <div className="app-eng-actions">
              <Button onClick={() => set({ ...draft, imported: undefined, preview: null })}>
                Liste bearbeiten
              </Button>
              <Button
                variant="primary"
                disabled={!data.canWrite || conflict || save.isPending}
                onClick={() => ask(true)}
              >
                Alle speichern
              </Button>
            </div>
            {confirm ? (
              <Dialog
                open
                title="Preisliste für die Firma speichern?"
                onRequestClose={() => ask(false)}
                footer={
                  <>
                    <Button onClick={() => ask(false)}>Zurück</Button>
                    <Button
                      variant="primary"
                      disabled={save.isPending || !data.canWrite || conflict}
                      onClick={() => save.mutate({ version, book: preview })}
                    >
                      Liste verbindlich speichern
                    </Button>
                  </>
                }
              >
                <p>
                  «{preview.name}» wird als v{version + 1} für {data.firm?.name} in allen
                  zugewiesenen Projekten verfügbar. Frühere Listen und Kalkulationen bleiben
                  unverändert.
                </p>
              </Dialog>
            ) : null}
          </>
        ) : (
          <CommercialForm
            problem={problem}
            origin={draft.initial}
            className="app-eng-stack"
            method="post"
            autoComplete="off"
            aria-label="Preisliste bearbeiten"
            onSubmit={(e) => {
              e.preventDefault();
              const result = parseBook(form);
              if (!result.ok) {
                show(result.error);
                return;
              }
              show(undefined);
              set({ ...draft, preview: result.value });
            }}
          >
            <BookInputs
              form={form}
              update={(next) => {
                show(undefined);
                set({ ...draft, form: next });
              }}
            />

            <div>
              <Button variant="primary" type="submit">
                Vorschau prüfen
              </Button>
            </div>
          </CommercialForm>
        )}
        <Failure error={save.error} />
      </div>
    );
  }
  return (
    <>
      {data.canWrite ? (
        <>
          <div className="app-eng-heading">
            <strong>Preis- und Leistungslisten in CHF</strong>
            <div className="app-eng-actions">
              <Button onClick={() => download.mutate(true)} disabled={download.isPending}>
                Excel-Vorlage
              </Button>
              <Button
                variant="primary"
                icon="plus"
                onClick={() => begin()}
                disabled={upload.isPending}
              >
                Neue Liste
              </Button>
            </div>
          </div>
          <form
            className="app-eng-fields"
            method="post"
            encType="multipart/form-data"
            aria-label="Preisliste importieren"
            onSubmit={(e) => {
              e.preventDefault();
              const file = new FormData(e.currentTarget).get("file");
              if (file !== null && typeof file !== "string") {
                upload.mutate(file);
              }
            }}
          >
            <Field type="file" name="file" label="Preisdatei" accept=".xlsx" required />
            <Button type="submit" disabled={upload.isPending}>
              {upload.isPending ? "Wird geprüft …" : "Import prüfen"}
            </Button>
          </form>
          <p>
            Excel-Vorlage mit den Blättern «Liste», «Artikelpreise» und «Leistungen». Stichtage als
            JJJJ-MM-TT, Rabatt in Prozent, z. B. 10 für 10 %. Leere Preise und Stundenansätze
            bleiben offen. Erst die bestätigte Vorschau wird gespeichert.
          </p>
          <Failure error={upload.error} />
        </>
      ) : null}
      <Failure error={download.error} />
      <Failure error={book.error} />
      {data.books.length ? (
        <VersionPicker
          label="Listenfassung"
          rows={data.books}
          value={selected}
          select={choose}
          placeholder="Aktuellste Liste"
        />
      ) : (
        <p className="app-eng-empty">Noch keine Liste. Für ein Budget genügen Pauschalen.</p>
      )}
      {book.data && !book.isError ? (
        <>
          <div className="app-eng-heading">
            <div className="app-eng-actions">
              <Tag>v{book.data.version}</Tag>
              <span>
                {book.data.by} · {stamp(book.data.at)}
              </span>
            </div>
            <div className="app-eng-actions">
              <Button disabled={download.isPending} onClick={() => download.mutate(false)}>
                Preisliste als Excel
              </Button>
              {data.canWrite ? (
                <Button disabled={upload.isPending} onClick={() => begin(book.data.definition)}>
                  Neue Fassung
                </Button>
              ) : null}
            </div>
          </div>
          <CostSheets
            key={selected}
            sheets={priceBookSheets(book.data.definition)}
            initial={book.data.definition.prices.length ? "Artikelpreise" : "Leistungen"}
          />
        </>
      ) : null}
    </>
  );
}
