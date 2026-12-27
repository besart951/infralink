import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { articleName, parseQuantity, validArticle, hasNewerArticle } from "@infralink/domain";
import type { Article, ArticleDefinition } from "@infralink/domain";
import type { ProjectScope } from "../../api/plan-queries.ts";
import { materialsQuery, publishArticle } from "../../api/material-queries.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Field, Toggle, DraftStatus, Dialog } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { MaterialPicker } from "./MaterialPicker.tsx";

const fields = [
  ["manufacturer", "Hersteller", true],
  ["number", "Artikelnummer", true],
  ["model", "Typ", true],
  ["unit", "Einheit", true],
  ["datasheet", "Datenblatt", false],
  ["supplier", "Lieferant", false],
  ["priceReference", "Preisreferenz", false],
] as const;
const empty: ArticleDefinition = {
  manufacturer: "",
  model: "",
  number: "",
  unit: "",
  datasheet: "",
  supplier: "",
  priceReference: "",
  accessories: [],
  alternatives: [],
};
type Props = {
  scope: ProjectScope;
  previous: Article | null;
  articles: Array<Article>;
  disabled: boolean;
  close: (saved?: Article) => void;
};
export function ArticleLibrary({ scope, previous, articles, disabled, close }: Props) {
  const initial = previous?.definition ?? empty;
  const [definition, set] = useState(initial);
  const [amounts, changeAmounts] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.accessories.map((a) => [a.articleId, String(a.quantity / 1000)])),
  );
  const [discard, ask] = useState(false),
    [confirmed, confirm] = useState(false);
  const client = useQueryClient(),
    session = useQuery(sessionQuery);
  const dirty = definition !== initial;
  const { alternatives, accessories } = definition;
  const byId = new Map(articles.map((a) => [a.id, a]));
  const selected = new Set([
    previous?.familyId,
    ...[...alternatives, ...accessories.map((a) => a.articleId)].map(
      (id) => byId.get(id)?.familyId,
    ),
  ]);
  const choices = articles.filter((a) => !selected.has(a.familyId));
  const options = choices.map((a) => ({ value: a.id, label: articleName(a) }));
  const save = useMutation({
    mutationFn: async () => {
      await verifyDraftSession(client, session.data);
      return publishArticle(scope, {
        definition,
        previousId: previous?.id ?? null,
        confirmed: true,
      });
    },
    onSuccess: async (a) => {
      await client.invalidateQueries({ queryKey: materialsQuery(scope).queryKey });
      close(a);
    },
    onError: () => client.invalidateQueries({ queryKey: materialsQuery(scope).queryKey }),
  });
  function change(update: Partial<ArticleDefinition>) {
    save.reset();
    confirm(false);
    set({ ...definition, ...update });
  }
  const duplicate =
    !previous &&
    articles.some(
      ({ definition: d }) =>
        d.manufacturer.toLowerCase() === definition.manufacturer.trim().toLowerCase() &&
        d.number.toLowerCase() === definition.number.trim().toLowerCase(),
    );
  const warning = disabled
    ? "Rolle oder Projekt geändert. Freigabe gesperrt."
    : previous && hasNewerArticle(articles, previous)
      ? "Bitte die neueste Fassung als Grundlage wählen."
      : duplicate
        ? "Hersteller und Artikelnummer sind bereits vergeben. Im Artikelkatalog die bestehende Fassung wählen."
        : fields.some(([key, , needed]) => needed && !definition[key].trim())
          ? "Hersteller, Artikelnummer, Typ und Einheit ausfüllen."
          : !validArticle(definition, articles, previous?.familyId)
            ? "Mengen prüfen. Alternativen müssen dieselbe Einheit verwenden."
            : "";
  function quit() {
    if (save.isPending) {
      return;
    }
    if (dirty) {
      ask(true);
    } else {
      close();
    }
  }
  const ref = (id: string) => {
    const a = byId.get(id);
    return a ? articleName(a) : "Artikel fehlt";
  };
  return (
    <Dialog
      open
      wide
      title={
        discard
          ? "Artikelfassung verwerfen?"
          : previous
            ? "Neue Artikelfassung · " + previous.definition.number
            : "Artikel freigeben"
      }
      onRequestClose={() => (discard ? ask(false) : quit())}
      footer={
        discard ? (
          <>
            <Button variant="danger" onClick={() => close()}>
              Entwurf verwerfen
            </Button>
            <Button variant="primary" onClick={() => ask(false)}>
              Weiter bearbeiten
            </Button>
          </>
        ) : (
          <>
            <Button disabled={save.isPending} onClick={quit}>
              Abbrechen
            </Button>
            <Button
              variant="primary"
              disabled={Boolean(warning) || !confirmed || save.isPending}
              onClick={() => save.mutate()}
            >
              Fassung v{(previous?.version ?? 0) + 1} freigeben
            </Button>
          </>
        )
      }
    >
      {discard ? (
        <p>Die noch nicht freigegebenen Artikelangaben gehen verloren.</p>
      ) : (
        <div className="app-eng-stack">
          <DraftStatus dirty={dirty} saving={save.isPending} />
          <fieldset className="app-eng-stack" disabled={save.isPending}>
            <legend>Artikeldaten</legend>
            <div className="app-mat-fields">
              {fields.map(([key, label, required]) =>
                previous && (key === "manufacturer" || key === "number") ? (
                  <p key={key}>
                    <strong>{label}</strong>
                    <br />
                    {initial[key]}
                  </p>
                ) : (
                  <Field
                    key={key}
                    label={label}
                    required={required}
                    maxLength={key === "unit" ? 30 : key === "datasheet" ? 500 : 150}
                    value={definition[key]}
                    placeholder={
                      key === "priceReference" ? "Nur Schlüssel, keine Preise" : undefined
                    }
                    onChange={(e) => change({ [key]: e.target.value })}
                  />
                ),
              )}
            </div>
          </fieldset>
          {articles.length ? (
            <fieldset className="app-eng-stack" disabled={save.isPending}>
              <legend>Zubehör und Alternativen</legend>
              {accessories.map(({ articleId }, i) => (
                <div key={articleId} className="app-eng-fields">
                  <Field
                    label={"Menge pro Einheit · " + ref(articleId)}
                    inputMode="decimal"
                    value={amounts[articleId] ?? ""}
                    error={
                      !parseQuantity(amounts[articleId] ?? "")
                        ? "Menge von 0.001 bis 999'999.999 mit höchstens drei Nachkommastellen eingeben."
                        : undefined
                    }
                    maxLength={14}
                    onChange={(e) => {
                      const value = e.target.value;
                      changeAmounts({ ...amounts, [articleId]: value });
                      change({
                        accessories: accessories.map((a) =>
                          a.articleId === articleId
                            ? { articleId, quantity: parseQuantity(value) ?? 0 }
                            : a,
                        ),
                      });
                    }}
                    required
                  />
                  <Button
                    aria-label={"Zubehör " + (i + 1) + " entfernen"}
                    onClick={() =>
                      change({ accessories: accessories.filter((a) => a.articleId !== articleId) })
                    }
                  >
                    Entfernen
                  </Button>
                </div>
              ))}
              {alternatives.map((id, i) => (
                <div className="app-eng-actions" key={id}>
                  <span>Alternative · {ref(id)}</span>
                  <Button
                    aria-label={"Alternative " + (i + 1) + " entfernen"}
                    onClick={() => change({ alternatives: alternatives.filter((x) => x !== id) })}
                  >
                    Entfernen
                  </Button>
                </div>
              ))}
              <div className="app-mat-fields">
                {accessories.length < 40 ? (
                  <MaterialPicker
                    label="Zubehör ergänzen"
                    value=""
                    placeholder="Artikel wählen"
                    options={options}
                    select={(articleId) => {
                      if (articleId) {
                        changeAmounts({ ...amounts, [articleId]: "1" });
                        change({ accessories: [...accessories, { articleId, quantity: 1000 }] });
                      }
                    }}
                  />
                ) : null}
                {definition.unit && alternatives.length < 40 ? (
                  <MaterialPicker
                    label="Alternative ergänzen"
                    value=""
                    placeholder={"Gleiche Einheit · " + definition.unit}
                    options={options.filter(
                      (o) => byId.get(o.value)?.definition.unit === definition.unit,
                    )}
                    select={(id) => {
                      if (id) {
                        change({ alternatives: [...alternatives, id] });
                      }
                    }}
                  />
                ) : null}
              </div>
            </fieldset>
          ) : null}
          <p>
            Die Freigabe gilt für alle Projekte im Mandanten und bleibt unveränderlich. Bestehende
            Zuordnungen behalten ihre Fassung.
          </p>
          {warning ? <p role="status">{warning}</p> : null}
          <label className="app-eng-actions">
            <Toggle
              label="Artikeldaten und Verweise geprüft"
              disabled={Boolean(warning) || save.isPending}
              checked={confirmed}
              onChange={(e) => confirm(e.currentTarget.checked)}
            />
            Artikeldaten und Verweise geprüft
          </label>
          {save.isError ? (
            <p role="alert" className="il-field-error">
              {problemOf(save.error)?.message ?? "Freigabe fehlgeschlagen."}
            </p>
          ) : null}
        </div>
      )}
      <UnsavedChangesGuard dirty={dirty} formSaving={save.isPending} onDiscard={() => close()} />
    </Dialog>
  );
}
