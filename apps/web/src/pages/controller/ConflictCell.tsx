import { Button } from "../../design-system/index.ts";

/** Konflikt in einer Zelle: mein Wert gegen den neu gespeicherten, beide sichtbar, die Wahl bleibt bei mir. */
export function ConflictCell({
  label,
  mine,
  theirs,
  onKeepMine,
  onTakeTheirs,
  onResolved,
}: {
  readonly label: string;
  readonly mine: string;
  readonly theirs: string;
  readonly onKeepMine: () => void;
  readonly onTakeTheirs: () => void;
  readonly onResolved: () => void;
}) {
  return (
    <span className="app-conflict" role="group" aria-label={`Konflikt ${label}`}>
      <span className="app-conflict-values">
        <span>
          <span className="il-meta-label">Meins:</span> {mine === "" ? "leer" : mine}
        </span>
        <span>
          <span className="il-meta-label">Neu:</span> {theirs === "" ? "leer" : theirs}
        </span>
      </span>
      <span className="app-row-actions">
        <Button
          size="sm"
          onClick={() => {
            onKeepMine();
            onResolved();
          }}
        >
          Meins behalten
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            onTakeTheirs();
            onResolved();
          }}
        >
          Neuen übernehmen
        </Button>
      </span>
    </span>
  );
}
