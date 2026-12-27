import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { offerDocument, offerSupplement, OFFER_VIEWS } from "@infralink/domain";
import type { PublicOffer, OfferView } from "@infralink/domain";
import { loadOffer, offerQuery, releaseOffer } from "../../api/cost-queries.ts";
import type { Estimate, Proposal, Offer } from "../../api/cost-queries.ts";
import { Button, Dialog, Field, Tag } from "../../design-system/index.ts";
import { CostSheets } from "./CostSheets.tsx";
import { chf, customerFile, detailName, publicRows, stamp } from "./cost-output.ts";
import { Cancel, VersionPicker, Failure } from "./cost-shared.tsx";
import type { WorkArea } from "./cost-shared.tsx";
function OfferDisplay({
  document,
  company,
  project,
  title,
  supplement,
}: {
  document: PublicOffer;
  company: string;
  project: string;
  title: string;
  supplement: Offer["supplement"];
}) {
  return (
    <div className="app-eng-stack app-cost-public">
      <div className="app-eng-heading">
        <strong>
          {supplement ? "Nachtrag" : "Offerte"} · {title}
        </strong>
        <Tag>{detailName[document.detail]}</Tag>
      </div>
      <p>
        {project} · {company}
      </p>
      {supplement ? (
        <p>
          Basis v{supplement.version} · {supplement.title} · bisher {chf(supplement.total)} ·
          Differenz {chf(supplement.difference)}
        </p>
      ) : null}
      <strong>Gesamttotal {chf(document.total)}</strong>
      {document.detail !== "total" ? (
        <CostSheets sheets={publicRows(document)} key={document.detail} />
      ) : null}
    </div>
  );
}
export function Offers({
  area,
  selected,
  choose,
}: {
  area: WorkArea;
  selected: string;
  choose: (id: string) => void;
}) {
  const { scope, data, verify } = area;
  const id = selected || data.offers[0]?.id || "";
  const loaded = useQuery(offerQuery(scope, id));
  const offer = loaded.isError ? null : loaded.data;
  const trace = data.releases.find((r) => r.offerId === id);
  const calculation = data.estimates.find((e) => e.id === trace?.estimateId);
  const download = useMutation({
    gcTime: 0,
    mutationFn: async (pdf: boolean) => {
      await verify();
      const fresh = await loadOffer(scope, id);
      await customerFile(fresh, pdf);
    },
  });
  return (
    <>
      {!data.offers.length ? (
        <p className="app-eng-empty">Für dieses Projekt ist noch keine Offerte freigegeben.</p>
      ) : (
        <VersionPicker
          label="Freigegebene Fassung"
          value={id}
          rows={data.offers.map((o) => ({
            ...o,
            name: [o.companyName, o.title, chf(o.total)].join(" · "),
          }))}
          select={choose}
          placeholder="Neueste Offerte"
        />
      )}
      <Failure error={loaded.error} />
      {loaded.isFetching && !offer ? <p role="status">Offerte wird geladen …</p> : null}
      {offer ? (
        <>
          <div className="app-eng-heading">
            <span>
              Freigegeben · v{offer.version} · {stamp(offer.at)}
            </span>
            <div className="app-eng-actions">
              <Button disabled={download.isPending} onClick={() => download.mutate(false)}>
                Offerte als Excel
              </Button>
              <Button
                variant="primary"
                disabled={download.isPending}
                onClick={() => download.mutate(true)}
              >
                Offerte als PDF
              </Button>
            </div>
          </div>
          <Failure error={download.error} />
          {trace && calculation ? (
            <p>
              Intern · Freigegeben von {trace.by} · Kalkulation v{calculation.version} ·{" "}
              {calculation.name}
            </p>
          ) : null}
          <OfferDisplay
            key={offer.id}
            document={offer.document}
            project={offer.projectName}
            company={offer.companyName}
            title={offer.title}
            supplement={offer.supplement}
          />
        </>
      ) : null}
    </>
  );
}
export function PrepareOffer({
  area,
  estimate,
  stop,
  released,
}: {
  area: WorkArea;
  estimate: Estimate;
  stop: () => void;
  released: (id: string) => void;
}) {
  const { scope, data, verify, refresh } = area;
  const [title, setTitle] = useState(""),
    [detail, select] = useState<OfferView>("total"),
    [baseId, choose] = useState("");
  const [confirm, ask] = useState<Proposal>();
  const base = data.offers.find((o) => o.id === baseId);
  const version = data.offers[0]?.version ?? 0;
  const proposal = offerDocument(estimate.result, detail);
  const release = useMutation({
    gcTime: 0,
    mutationFn: async (body: Proposal) => {
      await verify();
      return releaseOffer(scope, body);
    },
    onSuccess: async (o) => {
      await refresh();
      released(o.id);
    },
    onError: async () => {
      ask(undefined);
      await refresh();
    },
  });
  const blocked = !data.canWrite || release.isPending;
  if (!proposal || !data.firm) {
    return (
      <>
        <p role="alert">Diese Fassung kann nicht freigegeben werden.</p>
        <Button onClick={stop}>Zurück</Button>
      </>
    );
  }
  const supplement = offerSupplement(base, proposal.total);
  return (
    <div className="app-eng-stack">
      <div className="app-eng-heading">
        <strong>Freigabe aus Kalkulation v{estimate.version} vorbereiten</strong>
        <Cancel busy={release.isPending} reset={stop} />
      </div>
      <form
        method="post"
        autoComplete="off"
        aria-label="Offerte vorbereiten"
        className="app-eng-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocked && title.trim()) {
            ask({
              estimateId: estimate.id,
              detail,
              baseId: baseId || null,
              title: title.trim(),
              version,
            });
          }
        }}
      >
        <div className="app-cost-grid">
          <Field
            name="title"
            label="Titel der Offerte"
            maxLength={150}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            error={title && !title.trim() ? "Bitte einen Titel angeben." : undefined}
          />
          {data.offers.length ? (
            <VersionPicker
              label="Basis für Nachtrag"
              rows={data.offers.map((o) => ({ ...o, name: o.title + " · " + chf(o.total) }))}
              value={baseId}
              select={choose}
              placeholder="Eigenständige Offerte"
            />
          ) : null}
        </div>
        <fieldset className="app-cost-radio">
          <legend>Für den Bauherrn sichtbar</legend>
          {OFFER_VIEWS.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="detail"
                checked={detail === value}
                value={value}
                onChange={() => select(value)}
              />
              {detailName[value]}
            </label>
          ))}
        </fieldset>
        <p>
          Die Vorschau zeigt die Kundensicht. Bei «Positionen» sind Bezeichnungen und Mengen
          sichtbar. Verkaufspreise enthalten die anteiligen Zuschläge. Interne Ansätze und Quellen
          bleiben geschützt.
        </p>
        <OfferDisplay
          title={title.trim() || "Titel noch offen"}
          document={proposal}
          company={data.firm.name}
          project={estimate.projectName}
          supplement={supplement}
        />
        <div className="app-eng-actions">
          <Button type="submit" variant="primary" disabled={blocked}>
            Freigabe prüfen
          </Button>
        </div>
      </form>
      <Failure error={release.error} />
      {confirm ? (
        <Dialog
          open
          title={base ? "Nachtrag freigeben?" : "Offerte freigeben?"}
          onRequestClose={() => ask(undefined)}
          footer={
            <>
              <Button onClick={() => ask(undefined)}>Zurück</Button>
              <Button
                variant="primary"
                disabled={blocked || confirm.version !== version}
                onClick={() => release.mutate(confirm)}
              >
                Für Bauherrn freigeben
              </Button>
            </>
          }
        >
          <p>
            «{confirm.title}» · {detailName[confirm.detail]} · {chf(proposal.total)}
            {supplement ? " · Differenz " + chf(supplement.difference) : ""}
          </p>
          <p>
            Der Bauherr erhält Zugriff auf diese unveränderliche Fassung im Projekt «
            {estimate.projectName}». Es wird keine E-Mail versandt.
          </p>
          {confirm.version !== version ? (
            <p role="alert">Die Offertenliste hat sich geändert. Bitte erneut prüfen.</p>
          ) : null}
        </Dialog>
      ) : null}
    </div>
  );
}
