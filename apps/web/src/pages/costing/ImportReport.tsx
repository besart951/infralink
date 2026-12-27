import { COST_BASES, unitLabels, IMPORT_PRICE_STATES } from "@infralink/domain";
import type { ImportedRate } from "@infralink/domain";
import type { previewBook } from "../../api/cost-queries.ts";
import { LocalSheets } from "../engineering/LocalSheets.tsx";
import type { BookForm } from "./cost-form.ts";
export type PriceImport = Awaited<ReturnType<typeof previewBook>>;
export function importDraft(report: PriceImport): BookForm {
  const { name, source, validFrom, validUntil } = report;
  return {
    name,
    source,
    validFrom,
    validUntil,
    prices: report.prices.map(
      ({ cells: [reference = "", unit = "", price = "", discount = ""] }) => ({
        id: crypto.randomUUID(),
        reference,
        unit,
        price,
        discount,
      }),
    ),
    activities: report.activities.map(
      ({ cells: [name = "", label = "", minutes = "", hourly = ""] }) => ({
        id: crypto.randomUUID(),
        name,
        basis: COST_BASES.find((k) => unitLabels[k] === label) ?? "",
        minutes,
        hourly,
      }),
    ),
  };
}
function sheet(name: string, columns: Array<string>, rows: Array<ImportedRate>) {
  return {
    name,
    columns: ["Status", "Excel-Zeile", ...columns, "Hinweis"],
    rows: rows.map((r) => [
      r.status,
      r.row,
      ...r.cells.map((v, i) => (!v && columns[i]?.includes("CHF") ? "Offen" : v)),
      r.issue ?? "–",
    ]),
  };
}
export function ImportReport({ report: r }: { report: PriceImport }) {
  const all = [...r.prices, ...r.activities];
  const priceError = r.prices.find((row) => row.issue);
  const firstError = priceError ?? r.activities.find((row) => row.issue);
  const counts = IMPORT_PRICE_STATES.map(
    (state) => state + " " + all.filter((row) => row.status === state).length,
  );
  const sheets = [
    sheet("Artikelpreise", ["Referenz", "Einheit", "Preis CHF", "Rabatt %"], r.prices),
    sheet("Leistungen", ["Tätigkeit", "Bezug", "Minuten", "CHF/h"], r.activities),
  ];
  return (
    <div className="app-eng-stack">
      <strong>Importprüfung · {r.version ? "Vergleich mit v" + r.version : "Erste Liste"}</strong>
      <p>
        {r.name} · {r.source} · {r.validFrom} – {r.validUntil}
      </p>
      <p>
        {counts.join(" · ")} · In der Datei nicht mehr enthalten {r.omitted}
      </p>
      {!r.definition ? (
        <p role="alert">
          {r.issue ??
            (firstError
              ? (priceError ? "Artikelpreise" : "Leistungen") +
                " · Excel-Zeile " +
                firstError.row +
                " · " +
                firstError.issue
              : "Eingaben prüfen.")}{" "}
          Vor der Freigabe korrigieren.
        </p>
      ) : null}
      <LocalSheets
        sheets={sheets}
        initial={(firstError && !priceError) || !r.prices.length ? "Leistungen" : "Artikelpreise"}
      />
    </div>
  );
}
