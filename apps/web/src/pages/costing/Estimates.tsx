import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { estimateQuery, loadBook, loadEstimate } from "../../api/cost-queries.ts";
import type { Estimate } from "../../api/cost-queries.ts";
import { Button, Tag } from "../../design-system/index.ts";
import { CostSheets } from "./CostSheets.tsx";
import { Failure, VersionPicker, versionText } from "./cost-shared.tsx";
import type { WorkArea } from "./cost-shared.tsx";
import {
  chf,
  compareSheets,
  estimateSheets,
  resultSheets,
  stamp,
  workbook,
} from "./cost-output.ts";
import { beginCost, createDraft } from "./cost-form.ts";
import type { Form } from "./cost-form.ts";
import { EstimateEditor } from "./EstimateEditor.tsx";
import { PrepareOffer } from "./Offers.tsx";
import { CostTotals } from "./CostTotals.tsx";
type Editor =
  | { type: "estimate"; form: Form; version: number }
  | { type: "offer"; estimate: Estimate };
export function Estimates({
  area,
  prices,
  released,
}: {
  area: WorkArea;
  prices: () => void;
  released: (id: string) => void;
}) {
  const { data, scope, verify, tell, edit } = area;
  const [draft, start] = useState<Editor>(),
    [selection, choose] = useState(""),
    [before, compare] = useState("");
  const { estimates, materials, books, counts } = data;
  const id = selection || estimates[0]?.id || "";
  const current = useQuery(estimateQuery(scope, id));
  const saved = current.isError ? null : current.data;
  const source = useQuery(estimateQuery(scope, before));
  const previous = source.isError ? null : source.data;
  const material = materials.find((m) => m.id === saved?.materialId);
  const book = books.find((b) => b.id === saved?.bookId);
  const published = data.releases.some((r) => r.estimateId === id);
  const download = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      await verify();
      const fresh = await loadEstimate(scope, id);
      const price = fresh.bookId ? await loadBook(scope, fresh.bookId) : null;
      const earlier = before ? await loadEstimate(scope, before) : null;
      const out = estimateSheets(
        fresh,
        material ? versionText(material) : "–",
        price
          ? "v" + price.version + " · " + price.definition.name + " · " + price.definition.source
          : "–",
      );
      if (earlier) {
        out.push(...compareSheets(earlier, fresh));
      }
      await workbook(out, "Firmenintern-Kalkulation-v" + fresh.version);
    },
  });
  const begin = (next: Editor | undefined) => {
    edit(Boolean(next));
    start(next);
  };
  const select = (next: string) => {
    choose(next);
    compare("");
    tell("");
  };
  const modify = (form: Form) =>
    begin({ type: "estimate", version: estimates[0]?.version ?? 0, form });
  if (draft?.type === "estimate") {
    return (
      <EstimateEditor
        area={area}
        initial={draft.form}
        version={draft.version}
        stop={() => begin(undefined)}
        saved={(e) => {
          begin(undefined);
          select(e.id);
          tell("Kalkulation v" + e.version + " intern gespeichert.");
        }}
      />
    );
  }
  if (draft?.type === "offer") {
    return (
      <PrepareOffer
        area={area}
        estimate={draft.estimate}
        stop={() => begin(undefined)}
        released={released}
      />
    );
  }
  return (
    <>
      {data.canWrite && counts ? (
        <div className="app-eng-heading">
          <strong>{estimates.length ? "Gespeicherte Stände" : "Erste Kalkulation"}</strong>
          <div className="app-eng-actions">
            <Button icon="plus" onClick={() => modify(beginCost("budget", counts))}>
              Neues Budget
            </Button>
            {materials.length && books.length ? (
              <Button
                variant={saved && saved.result.total !== null ? "secondary" : "primary"}
                icon="plus"
                onClick={() => modify(beginCost("detail", counts))}
              >
                Detailkalkulation
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {data.canWrite && (!materials.length || !books.length) ? (
        <div className="app-eng-stack app-eng-empty">
          <strong>Grundlage für eine Detailkalkulation</strong>
          <p>
            Material und Preise kommen aus gespeicherten Fassungen. Für ein Budget genügen
            Pauschalen.
          </p>
          <div className="app-eng-actions">
            {!materials.length ? (
              <Link
                className="il-btn"
                params={{ tenantId: scope.tenantId, projectId: scope.projectId }}
                to="/m/$tenantId/projekte/$projectId/material"
              >
                Materialauszug erstellen
              </Link>
            ) : null}
            {!books.length ? (
              <Button
                variant={saved && saved.result.total !== null ? "secondary" : "primary"}
                onClick={prices}
              >
                Preisliste erfassen
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {!estimates.length && !data.canWrite ? (
        <p className="app-eng-empty">Noch keine Kalkulation für deine Firma in diesem Projekt.</p>
      ) : null}
      {estimates.length ? (
        <div className="app-cost-grid">
          <VersionPicker
            label="Kalkulation"
            value={id}
            rows={estimates.map((e) => ({ ...e, name: e.name + " · " + chf(e.total) }))}
            select={select}
            placeholder="Aktuellster Stand"
          />
          {estimates.some((e) => saved && e.version < saved.version) ? (
            <VersionPicker
              label="Vergleich mit"
              value={before}
              rows={estimates.filter((e) => saved && e.version < saved.version)}
              select={compare}
              placeholder="Kein Vergleich"
            />
          ) : null}
        </div>
      ) : null}
      <Failure error={current.error} />
      <Failure error={source.error} />
      <Failure error={download.error} />
      {current.isFetching && !saved ? <p role="status">Stand wird geladen …</p> : null}
      {saved ? (
        <div className="app-eng-stack" key={saved.id}>
          <div className="app-eng-heading">
            <div className="app-eng-actions">
              <Tag>{saved.input.mode === "budget" ? "Budget" : "Detail"}</Tag>
              <strong>{versionText(saved)}</strong>
              {published ? <Tag>Als Offerte freigegeben</Tag> : null}
            </div>
            <div className="app-eng-actions">
              <Button disabled={download.isPending} onClick={() => download.mutate()}>
                Internes Excel
              </Button>
              {data.canWrite ? (
                <Button onClick={() => modify(createDraft(saved))}>
                  Als neuen Stand bearbeiten
                </Button>
              ) : null}
              {data.canWrite && saved.result.total !== null ? (
                <Button variant="primary" onClick={() => begin({ type: "offer", estimate: saved })}>
                  Offerte vorbereiten
                </Button>
              ) : null}
            </div>
          </div>
          <p>
            {saved.by} · {stamp(saved.at)} · Stichtag {saved.input.date}
          </p>
          {material && book ? (
            <p>
              Material {versionText(material)} · Preisliste {versionText(book)} ·{" "}
              {saved.input.includeEstimates ? "mit" : "ohne"} Schätzmengen
            </p>
          ) : null}
          <p>
            Zuschlag {saved.input.markup / 100} % · Reserve {saved.input.reserve / 100} % ·
            Zielmarge {saved.input.margin / 100} %
          </p>
          <CostTotals result={saved.result} />
          {previous ? (
            <strong>
              Änderung zu v{previous.version} ·{" "}
              {chf(
                previous.result.total === null || saved.result.total === null
                  ? null
                  : saved.result.total - previous.result.total,
              )}
            </strong>
          ) : null}
          <CostSheets
            key={previous?.id ?? "single"}
            sheets={[
              ...(previous ? compareSheets(previous, saved) : []),
              ...resultSheets(saved.result),
            ]}
          />
        </div>
      ) : null}
    </>
  );
}
