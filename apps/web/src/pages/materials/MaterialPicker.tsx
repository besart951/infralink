import { useState } from "react";
import { Field, SearchInput, Button } from "../../design-system/index.ts";
type PickOption = { value: string; label: string };
type Props = {
  label: string;
  value: string;
  options: Array<PickOption>;
  placeholder: string;
  select: (id: string) => void;
  required?: boolean;
  dirty?: boolean;
};
const pageSize = 40;
export function MaterialPicker({
  label,
  value,
  select,
  options,
  placeholder,
  required,
  dirty,
}: Props) {
  const [filter, search] = useState(""),
    [start, page] = useState(0);
  const term = filter.trim().toLowerCase();
  const hits = term ? options.filter((o) => o.label.toLowerCase().includes(term)) : options;
  const from = start >= hits.length ? 0 : start;
  const items = hits.slice(from, from + pageSize);
  const current =
    value && !items.some((o) => o.value === value)
      ? options.find((o) => o.value === value)
      : undefined;
  const searchable = options.length > pageSize || Boolean(filter);
  const end = from + items.length;
  return (
    <div className="app-eng-stack">
      {searchable ? (
        <SearchInput
          label={label + " suchen"}
          placeholder={label + " suchen"}
          value={filter}
          onChange={(e) => {
            search(e.target.value);
            page(0);
          }}
        />
      ) : null}
      <Field
        label={label}
        value={value}
        dirty={dirty}
        required={required}
        options={[{ value: "", label: placeholder }, ...(current ? [current] : []), ...items]}
        hint={
          !hits.length
            ? term
              ? "Keine Treffer. Suche anpassen."
              : "Keine Auswahl verfügbar."
            : searchable
              ? from + 1 + "–" + end + " von " + hits.length + " Treffern"
              : undefined
        }
        onChange={(e) => select(e.target.value)}
      />
      {hits.length > pageSize ? (
        <div className="app-eng-actions">
          <Button
            size="sm"
            disabled={!from}
            aria-label={"Zurück · " + label}
            onClick={() => page(from - pageSize)}
          >
            Zurück
          </Button>
          <Button
            size="sm"
            disabled={end >= hits.length}
            aria-label={"Weiter · " + label}
            onClick={() => page(end)}
          >
            Weiter
          </Button>
        </div>
      ) : null}
    </div>
  );
}
