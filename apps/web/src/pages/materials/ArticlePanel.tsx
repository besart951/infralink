import { useState } from "react";
import { articleName, hasNewerArticle } from "@infralink/domain";
import type { Article } from "@infralink/domain";
import { Button, EmptyState, Tag } from "../../design-system/index.ts";
import type { Materials } from "../../api/material-queries.ts";
import type { ProjectScope } from "../../api/plan-queries.ts";
import { ArticleLibrary } from "./ArticleLibrary.tsx";
import { MaterialPicker } from "./MaterialPicker.tsx";

export function ArticlePanel({
  scope,
  data,
  newLine,
  hold,
  disabled,
  dirty,
}: {
  scope: ProjectScope;
  data: Materials;
  newLine: (article: Article) => void;
  hold: () => void;
  disabled: boolean;
  dirty: boolean;
}) {
  const { articles, canPublish, canEdit } = data;
  const [library, publish] = useState<Article | null>();
  const [selected, choose] = useState(""),
    [notice, tell] = useState("");
  const active = articles.find((a) => a.id === selected) ?? articles[0];
  const def = active?.definition;
  const newer = active && hasNewerArticle(articles, active);
  const names = new Map(articles.map((a) => [a.id, articleName(a)]));
  return (
    <div className="app-eng-stack">
      <div className="app-eng-heading">
        <strong>
          Freigegebene Artikel · {articles.length} {articles.length === 1 ? "Fassung" : "Fassungen"}
        </strong>
        {canPublish ? (
          <Button
            variant={active ? "secondary" : "primary"}
            icon="plus"
            disabled={dirty || disabled}
            onClick={() => {
              hold();
              publish(null);
            }}
          >
            Neuer Artikel
          </Button>
        ) : null}
      </div>
      {dirty && canPublish ? (
        <p>Für eine neue Freigabe zuerst den Materialentwurf speichern oder verwerfen.</p>
      ) : null}
      {notice ? <p role="status">{notice}</p> : null}
      {active && def ? (
        <>
          <MaterialPicker
            label="Artikelfassung"
            placeholder="Fassung wählen"
            value={active.id}
            options={articles.map((a) => ({ value: a.id, label: articleName(a) }))}
            select={(id) => {
              choose(id);
              tell("");
            }}
          />
          <div className="app-eng-actions">
            <Tag>{newer ? "Frühere Fassung" : "Neueste Fassung"}</Tag>
            <span>
              Freigegeben am {new Date(active.approvedAt).toLocaleDateString("de-CH")}
              {active.approvedBy ? " · " + active.approvedBy : ""}
            </span>
          </div>
          <dl className="app-mat-details">
            {(
              [
                ["Einheit", def.unit],
                ["Datenblatt", def.datasheet],
                ["Lieferant", def.supplier],
                ["Preisreferenz", def.priceReference],
                [
                  "Zubehör",
                  def.accessories
                    .map((a) => String(a.quantity / 1000) + " × " + names.get(a.articleId))
                    .join(", "),
                ],
                ["Alternativen", def.alternatives.map((id) => names.get(id)).join(", ")],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value || "–"}</dd>
              </div>
            ))}
          </dl>
          <div className="app-eng-actions">
            {canEdit ? (
              <Button variant="primary" disabled={disabled} onClick={() => newLine(active)}>
                Artikel zuordnen
              </Button>
            ) : null}
            {canPublish && !newer ? (
              <Button
                disabled={dirty || disabled}
                onClick={() => {
                  hold();
                  publish(active);
                }}
              >
                Neue Artikelfassung
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <EmptyState
          title="Noch keine Artikel"
          text={
            canPublish
              ? "Geben Sie zuerst einen Artikel mit Hersteller, Nummer, Typ und Einheit frei."
              : "Für Zuordnungen muss die Katalogverantwortung zuerst Artikel freigeben."
          }
        />
      )}
      {library !== undefined ? (
        <ArticleLibrary
          scope={scope}
          articles={articles}
          previous={library}
          disabled={!canPublish || disabled}
          close={(a) => {
            publish(undefined);
            if (a) {
              choose(a.id);
              tell(articleName(a) + " freigegeben.");
            }
          }}
        />
      ) : null}
    </div>
  );
}
