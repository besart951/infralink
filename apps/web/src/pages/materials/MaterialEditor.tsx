import { useState } from "react";
import {
  materialStageLabels as stages,
  materialKindLabels as kinds,
  articleName,
  sourceKey,
  parseQuantity,
  MATERIAL_SOURCES,
} from "@infralink/domain";
import type { Article, MaterialSource, MaterialIssue, SourceKind } from "@infralink/domain";
import { Button, Field, Toggle, Tag, Dialog } from "../../design-system/index.ts";
import { MaterialPicker } from "./MaterialPicker.tsx";
import { problemText } from "./material-edit.ts";
import type { FormLine } from "./material-edit.ts";

export function MaterialEditor({
  articles,
  sources,
  line,
  base,
  issue,
  change,
  remove,
  disabled,
}: {
  articles: Array<Article>;
  sources: Array<MaterialSource>;
  line: FormLine;
  base?: FormLine;
  issue?: MaterialIssue;
  change: (line: FormLine) => void;
  remove: () => void;
  disabled: boolean;
}) {
  const [drop, ask] = useState(false);
  const [preferred, prefer] = useState<SourceKind>("device");
  const byId = new Map(articles.map((a) => [a.id, a]));
  const primary = byId.get(line.articleId);
  const chosen = byId.get(line.choiceId ?? line.articleId);
  const kind = line.stage === "manual" ? "manual" : (line.source?.kind ?? preferred);
  const options = sources.filter((s) => s.kind === kind);
  const key = line.source ? sourceKey(line.source) : "";
  const live = options.find((s) => sourceKey(s) === key);
  const stale = Boolean(line.source && issue?.code === "SOURCE");
  const refs = (id: string) => {
    const a = byId.get(id);
    return a ? articleName(a) : "Fassung fehlt";
  };
  const update = (patch: Partial<FormLine>) => change({ ...line, ...patch });
  const noteOnly = kind === "manual";
  return (
    <fieldset className="app-eng-stack" disabled={disabled}>
      <legend>Zuordnung bearbeiten</legend>
      <div className="app-mat-fields">
        <Field
          label="Herkunft"
          value={kind}
          dirty={!base || base.stage !== line.stage || base.source?.kind !== line.source?.kind}
          options={[
            ...MATERIAL_SOURCES.map((value) => ({ value, label: kinds[value] })),
            { value: "manual", label: "Manueller Eintrag" },
          ]}
          onChange={(e) => {
            const active = MATERIAL_SOURCES.find((k) => k === e.target.value);
            if (active) {
              prefer(active);
            }
            update({ source: null, stage: active ? "estimated" : "manual" });
          }}
        />
        {!noteOnly ? (
          <MaterialPicker
            key={kind}
            label={kinds[kind]}
            placeholder="Quelle wählen"
            required
            value={stale ? "" : key}
            dirty={
              line.source?.id !== base?.source?.id || line.source?.version !== base?.source?.version
            }
            options={options.map((s) => ({
              value: sourceKey(s),
              label: s.label + " · v" + s.version,
            }))}
            select={(id) => update({ source: options.find((s) => sourceKey(s) === id) ?? null })}
          />
        ) : null}
        {kind === "device" || kind === "module" ? (
          <Field
            label="Mengenart"
            options={[
              { value: "estimated", label: stages.estimated },
              { value: "confirmed", label: stages.confirmed },
            ]}
            value={line.stage}
            dirty={base?.stage !== line.stage}
            onChange={(e) =>
              update({ stage: e.target.value === "confirmed" ? "confirmed" : "estimated" })
            }
          />
        ) : null}
      </div>
      {stale && line.source ? (
        <div className="app-eng-stack">
          <p className="il-field-error">
            Bisheriger Bezug · {line.source.label} · v{line.source.version}
          </p>
          {live ? (
            <div className="app-eng-actions">
              <span>
                Jetzt · {live.label} · v{live.version}
              </span>
              <Button onClick={() => update({ source: live })}>Aktuellen Bezug bestätigen</Button>
            </div>
          ) : (
            <p>Diese Quelle ist nicht mehr verfügbar. Bezug neu wählen oder Zuordnung entfernen.</p>
          )}
        </div>
      ) : null}
      {kind === "plan" ? (
        <p>
          Offene Planpositionen zählen nur als Schätzung. Nach der Verknüpfung den Bezug auf das
          Feldgerät umstellen.
        </p>
      ) : null}
      <div className="app-mat-fields">
        <MaterialPicker
          label="Artikel"
          required
          placeholder="Fassung wählen"
          value={line.articleId}
          dirty={base?.articleId !== line.articleId}
          options={articles.map((a) => ({ value: a.id, label: articleName(a) }))}
          select={(id) => update({ articleId: id, choiceId: null, accessories: [] })}
        />
        {primary?.definition.alternatives.length ? (
          <Field
            label="Ausführung"
            value={line.choiceId ?? ""}
            dirty={base?.choiceId !== line.choiceId}
            options={[
              { value: "", label: "Original · " + primary.definition.number },
              ...primary.definition.alternatives.map((value) => ({ value, label: refs(value) })),
            ]}
            onChange={(e) => update({ choiceId: e.target.value || null, accessories: [] })}
          />
        ) : null}
        <Field
          label={chosen ? "Menge · " + chosen.definition.unit : "Menge"}
          value={line.amount}
          maxLength={14}
          required
          inputMode="decimal"
          dirty={base?.amount !== line.amount}
          error={
            line.amount && !parseQuantity(line.amount)
              ? "Positive Menge mit maximal drei Nachkommastellen eingeben."
              : undefined
          }
          onChange={(e) => update({ amount: e.target.value })}
        />
        <Field
          label="Vermerk"
          value={line.note}
          maxLength={500}
          required={noteOnly}
          dirty={base?.note !== line.note}
          onChange={(e) => update({ note: e.target.value })}
        />
      </div>
      {chosen?.definition.accessories.length ? (
        <div className="app-eng-stack">
          <strong>Zubehör je {chosen.definition.unit}</strong>
          {chosen.definition.accessories.map(({ articleId, quantity }) => {
            const checked = line.accessories.includes(articleId);
            const label =
              String(quantity / 1000) +
              " " +
              (byId.get(articleId)?.definition.unit ?? "") +
              " · " +
              refs(articleId);
            return (
              <label key={articleId} className="app-eng-actions">
                <Toggle
                  label={label}
                  checked={checked}
                  onChange={() =>
                    update({
                      accessories: checked
                        ? line.accessories.filter((id) => id !== articleId)
                        : [...line.accessories, articleId],
                    })
                  }
                />
                {label}
                {checked !== (base?.accessories.includes(articleId) ?? false) ? (
                  <Tag>Geändert</Tag>
                ) : null}
              </label>
            );
          })}
        </div>
      ) : null}
      {line.accessories.length ? <p>Bei einem Artikelwechsel wählen Sie das Zubehör neu.</p> : null}
      <div className="app-eng-heading">
        <span role="status">{issue ? problemText[issue.code] : "Zuordnung vollständig"}</span>
        <Button variant="ghost" onClick={() => ask(true)}>
          Zuordnung entfernen
        </Button>
      </div>
      {drop ? (
        <Dialog
          open
          title="Zuordnung entfernen?"
          onRequestClose={() => ask(false)}
          footer={
            <>
              <Button variant="primary" onClick={() => ask(false)}>
                Abbrechen
              </Button>
              <Button variant="danger" disabled={disabled} onClick={remove}>
                Aus Entwurf entfernen
              </Button>
            </>
          }
        >
          <p>
            {chosen ? articleName(chosen) : "Diese Position"} entfällt beim Speichern. Geräte,
            Module und frühere Auszüge bleiben bestehen.
          </p>
        </Dialog>
      ) : null}
    </fieldset>
  );
}
