import { useQuery } from "@tanstack/react-query";
import { catalogVersionQuery } from "../../api/catalog-queries.ts";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";
import { Button, Dialog } from "../../design-system/index.ts";
import type { ObjectEditColumn } from "../../design-system/index.ts";
import type { DraftEdit, ListDraft } from "../../drafts/use-list-draft.ts";
import type { DraftField } from "./device-draft.ts";
import { addressOf, draftRowOf, objectKey } from "./device-draft.ts";
import type { parseCells } from "./paste.ts";
import { pasteColumns, pasteIssue } from "./paste.ts";

export type PasteSource = {
  readonly cells: ReturnType<typeof parseCells>;
  readonly start: number;
  readonly column: ObjectEditColumn;
  readonly version: number;
  readonly targets: ReadonlyArray<{ readonly id: string; readonly version: number }>;
};
type Props = {
  readonly tenantId: string;
  readonly source: PasteSource;
  readonly detail: DeviceDetailDto;
  readonly draft: ListDraft<DraftField>;
  readonly locked: boolean;
  readonly editable: (object: ObjectRowDto) => boolean;
  readonly onApply: (edits: ReadonlyArray<DraftEdit<DraftField>>) => void;
  readonly onClose: () => void;
};

export function PasteDialog({
  tenantId,
  source,
  detail,
  draft,
  locked,
  editable,
  onApply,
  onClose,
}: Props) {
  const columns = pasteColumns(source.column);
  const cells = source.cells.ok ? source.cells.value : [];
  const catalogId = detail.device.catalogVersionId;
  const needsCatalog = cells.some((row) =>
    row.some(
      (value, index) => value !== "" && ["stateText", "nc"].includes(columns[index]?.field ?? ""),
    ),
  );
  const catalog = useQuery({
    ...catalogVersionQuery(tenantId, catalogId ?? ""),
    enabled: needsCatalog && !!catalogId,
  });
  const changed =
    detail.device.version !== source.version ||
    source.targets.some((row, index) => {
      const current = detail.objects[source.start + index];
      return row.id !== current?.id || row.version !== current.version;
    });
  const edits: Array<DraftEdit<DraftField>> = [];
  const preview = cells.flatMap((line, y) =>
    line.map((value, x) => {
      const object = detail.objects[source.start + y];
      const column = columns[x];
      const field = column?.field;
      const key = object ? objectKey(detail.device.id, object.id) : "";
      const optional =
        object && detail.optionals.some((entry) => entry.address === addressOf(object));
      const row = object ? draftRowOf(object, !!optional, detail.device.textIndividual) : undefined;
      const before = row && field ? draft.value(key, row, field) : undefined;
      function issue() {
        if (locked) {
          return "Gesperrt";
        }
        if (!object || !row) {
          return "Kein aktives Objekt";
        }
        if (!column) {
          return x === columns.length ? "Berechnet" : "Nicht beschreibbar";
        }
        if (!editable(object)) {
          return "Keine Berechtigung";
        }
        if (optional && draft.value(key, row, "active") !== "true") {
          return "Deaktiviert";
        }
        if (value === before) {
          return undefined;
        }
        if (draft.isDirty(key, column.field)) {
          return "Eigener Entwurf";
        }
        return pasteIssue(column.field, value, object, catalog.data);
      }
      const error = issue();
      if (!error && row && field && before !== value) {
        edits.push({ id: key, row, field, value });
      }
      return {
        position: `${y + 1} · ${x + 1}`,
        name: object ? addressOf(object) : "–",
        label:
          column?.label ??
          (x === columns.length ? "Flags" : x === columns.length + 1 ? "Aktiv" : "–"),
        before,
        value,
        error,
      };
    }),
  );
  const message = !source.cells.ok
    ? source.cells.error
    : changed
      ? "Die Objekte haben sich geändert. Bitte abbrechen und erneut einfügen."
      : locked
        ? "Das Feldgerät ist gesperrt."
        : needsCatalog && !catalog.data
          ? catalog.isError || !catalogId
            ? "Katalog nicht verfügbar."
            : "Katalog wird geprüft …"
          : preview.some((cell) => cell.error)
            ? "Bitte markierte Zellen in der Quelle korrigieren und erneut einfügen."
            : undefined;
  const blocked = message !== undefined || edits.length === 0;
  return (
    <Dialog
      open
      wide
      title="Excel-Zellen prüfen"
      onClose={onClose}
      footer={
        <>
          <Button data-autofocus onClick={onClose}>
            Abbrechen
          </Button>
          <Button
            variant="primary"
            disabled={blocked}
            onClick={() => {
              if (!blocked) {
                onApply(edits);
                onClose();
              }
            }}
          >
            Übernehmen ({edits.length === 1 ? "1 Änderung" : edits.length + " Änderungen"})
          </Button>
        </>
      }
    >
      <div>
        <strong>{detail.device.name}</strong> · Leere Zellen löschen bestehende Werte. Änderungen
        bleiben bis «Alle speichern» im Entwurf.
      </div>
      {message ? (
        <div role="alert" className="il-field-error">
          {message}
        </div>
      ) : null}
      {source.cells.ok && !changed ? (
        <div
          className="app-table-scroll app-paste-preview"
          tabIndex={0}
          role="region"
          aria-label="Zuordnung der Excel-Zellen"
        >
          <table className="il-table">
            <thead>
              <tr>
                <th>Zeile · Spalte</th>
                <th>Objekt</th>
                <th>Feld</th>
                <th>Bisher</th>
                <th>Neu</th>
                <th>Prüfung</th>
              </tr>
            </thead>
            <tbody>
              {preview.map((cell) => (
                <tr key={cell.position}>
                  <td>{cell.position}</td>
                  <td>{cell.name}</td>
                  <td>{cell.label}</td>
                  <td>{cell.before === undefined ? "–" : cell.before || <em>Leer</em>}</td>
                  <td>{cell.value || <em>Leer</em>}</td>
                  <td>
                    {cell.error ? (
                      <span className="il-field-error">{cell.error}</span>
                    ) : cell.before === cell.value ? (
                      "Unverändert"
                    ) : cell.value === "" ? (
                      "Löschen"
                    ) : (
                      "Ändern"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Dialog>
  );
}
