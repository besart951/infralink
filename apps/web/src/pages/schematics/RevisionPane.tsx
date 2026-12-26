import { useState } from "react";
import type { PlanScope, PlanData } from "../../api/plan-queries.ts";
import { Button } from "../../design-system/index.ts";
import { usePlanPdf } from "./use-plan-pdf.ts";
import { PlanSheet } from "./PlanSheet.tsx";
import type { Selection } from "./plan-edit.ts";
const ignore = () => undefined;
type Props = {
  scope: PlanScope;
  plan: PlanData;
  id: string | undefined;
  focus: (id: string) => void;
};
export function RevisionPane({ scope, plan, id, focus }: Props) {
  const { doc, failed } = usePlanPdf(scope);
  const { drawing } = plan;
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<{
    page: number;
    id: string | undefined;
    selection: Selection;
  }>();
  const manual = selected?.id === id ? selected : undefined;
  const page = manual?.page ?? drawing.positions.find((p) => p.id === id)?.page ?? 1;
  const selection: Selection =
    manual?.selection ?? (id ? { kind: "position", id } : { kind: "overview" });
  const [marks, setMarks] = useState(true);
  return (
    <section className="rev-pane" aria-label={"Rev. " + plan.revision.index}>
      <div className="plan-tools">
        <strong>
          Rev. {plan.revision.index} · Stand {plan.version}
        </strong>
        <div className="plan-actions">
          {drawing.pages.length > 1 ? (
            <select
              className="il-select"
              aria-label="Planseite"
              value={page}
              onChange={(e) =>
                setSelected({ id, page: Number(e.target.value), selection: { kind: "overview" } })
              }
            >
              {drawing.pages.map((_, i) => (
                <option value={i + 1} key={i}>
                  Seite {i + 1}
                </option>
              ))}
            </select>
          ) : null}
          <Button size="sm" variant="ghost" aria-pressed={!marks} onClick={() => setMarks(!marks)}>
            Original
          </Button>
          <Button
            size="sm"
            aria-label="Verkleinern"
            disabled={zoom <= 1}
            onClick={() => setZoom(zoom - 0.5)}
          >
            −
          </Button>
          <Button size="sm" variant="ghost" title="Auf Breite einpassen" onClick={() => setZoom(1)}>
            {zoom * 100} %
          </Button>
          <Button
            size="sm"
            aria-label="Vergrössern"
            disabled={zoom >= 5}
            onClick={() => setZoom(zoom + 0.5)}
          >
            +
          </Button>
        </div>
      </div>
      {doc ? (
        <PlanSheet
          key={page}
          pdf={doc}
          page={page}
          drawing={drawing}
          selection={selection}
          zoom={zoom}
          editable={false}
          mode={undefined}
          click={ignore}
          move={ignore}
          marks={marks}
          select={(next) => {
            if (next.kind === "position") {
              setSelected(undefined);
              focus(next.id);
            } else {
              setSelected({ page, id, selection: next });
            }
          }}
        />
      ) : failed ? (
        <p role="alert">PDF nicht lesbar</p>
      ) : (
        <p role="status">PDF wird geöffnet …</p>
      )}
    </section>
  );
}
