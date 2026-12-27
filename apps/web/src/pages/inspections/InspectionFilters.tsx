import {
  INSPECTION_KINDS,
  INSPECTION_OUTCOMES,
  inspectionKinds,
  inspectionStates,
} from "@infralink/domain";
import { Button, Field, SearchInput } from "../../design-system/index.ts";
const initialFilter = { q: "", state: "", kind: "", offset: 0 };
export type Filter = typeof initialFilter;
type Props = { filter: Filter; onChange: (next: Filter) => void };
export function InspectionFilters({ filter, onChange }: Props) {
  function change(update: Partial<Filter>) {
    onChange({ ...filter, offset: 0, ...update });
  }
  return (
    <div className="app-inspect-filters">
      <SearchInput
        label="Prüfpunkte suchen"
        placeholder="Name, BMK, Klemme …"
        value={filter.q}
        maxLength={160}
        onChange={(e) => change({ q: e.target.value })}
      />
      <Field
        label="Art"
        value={filter.kind}
        onChange={(e) => change({ kind: e.target.value })}
        options={[
          { value: "", label: "Alle Arten" },
          ...INSPECTION_KINDS.map((kind) => ({ value: kind, label: inspectionKinds[kind] })),
        ]}
      />
      <Field
        label="Ergebnis"
        value={filter.state}
        onChange={(e) => change({ state: e.target.value })}
        options={[
          { value: "", label: "Alle Ergebnisse" },
          ...(["open", ...INSPECTION_OUTCOMES] as const).map((s) => ({
            value: s,
            label: inspectionStates[s],
          })),
        ]}
      />
      {filter.q || filter.kind || filter.state ? (
        <Button onClick={() => onChange(initialFilter)}>Zurücksetzen</Button>
      ) : null}
    </div>
  );
}
