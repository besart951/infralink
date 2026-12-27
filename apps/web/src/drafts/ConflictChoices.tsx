import { useId } from "react";
import type { Decisions, FieldConflict } from "./merge-fields.ts";

export function ConflictChoices({
  items,
  decisions,
  choose,
}: {
  items: Array<FieldConflict>;
  decisions: Decisions;
  choose: (next: Decisions) => void;
}) {
  const id = useId();
  return (
    <>
      {items.map((c) => (
        <fieldset className="app-eng-stack" key={c.key}>
          <legend>{c.title}</legend>
          {(["mine", "theirs"] as const).map((side) => (
            <label key={side}>
              <input
                type="radio"
                name={id + c.key}
                checked={decisions[c.key] === side}
                onChange={() => choose({ ...decisions, [c.key]: side })}
              />{" "}
              {side === "mine" ? "Mein Wert" : "Neuer Wert"} · {c[side]}
            </label>
          ))}
        </fieldset>
      ))}
    </>
  );
}
