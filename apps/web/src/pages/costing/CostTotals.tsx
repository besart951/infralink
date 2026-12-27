import type { CostResult } from "@infralink/domain";
import { chf, totals } from "./cost-output.ts";
export function CostTotals({ result }: { result: CostResult }) {
  return (
    <>
      <dl className="app-cost-totals">
        {totals(result).map(([label, amount]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{chf(amount)}</dd>
          </div>
        ))}
      </dl>
      {result.open.length ? (
        <div className="app-eng-stack app-eng-empty">
          <strong>Freigabe gesperrt · {result.open.length} offen</strong>
          {result.open.slice(0, 3).map((issue, i) => (
            <p key={i}>{issue}</p>
          ))}
          {result.open.length > 3 ? <p>Alle Hinweise stehen im Blatt «Offen».</p> : null}
        </div>
      ) : null}
    </>
  );
}
