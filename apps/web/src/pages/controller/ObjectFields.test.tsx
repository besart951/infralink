import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { useListDraft } from "../../drafts/use-list-draft.ts";
import { draftRowOf, objectKey } from "./device-draft.ts";
import type { DraftField } from "./device-draft.ts";
import { detail, object } from "./device.fixture.ts";
import { ObjectFields } from "./ObjectFields.tsx";

afterEach(cleanup);

function Example({
  remote = false,
  editable = true,
  execution = false,
  hardware = true,
  blocked,
}: {
  remote?: boolean;
  editable?: boolean;
  execution?: boolean;
  hardware?: boolean;
  blocked?: string;
}) {
  const draft = useListDraft<DraftField>({ history: true });
  const entry = object({
    hwPoints: hardware ? { DO: 0, AO: 1, AI: 0, DI: 0 } : { DO: 0, AO: 0, AI: 0, DI: 0 },
    textIndividual: remote ? "West" : "1-146",
    overrides: remote ? ["textIndividual"] : [],
    version: remote ? 2 : 1,
  });
  const row = draftRowOf(entry, false, detail);
  return (
    <>
      <ObjectFields
        detail={execution ? { ...detail, canEdit: ["execution-data"] } : detail}
        blocked={blocked}
        object={entry}
        row={row}
        editable={editable}
        draft={draft}
        onChange={(field, value) =>
          draft.set(objectKey(detail.device.id, entry.id), row, field, value)
        }
        onResolved={vi.fn()}
        onClose={vi.fn()}
      />
      <button type="button" onClick={draft.undo}>
        Rückgängig
      </button>
      <button type="button" onClick={draft.redo}>
        Wiederholen
      </button>
    </>
  );
}

test("FA-505/554: bewusst leer, erben und rückgängig im selben Entwurf", async () => {
  const user = userEvent.setup();
  render(<Example />);
  const text = screen.getByLabelText("Text individuell am Objekt");
  expect(document.activeElement).toBe(text);
  await user.click(screen.getByText("Objekttext leeren"));
  expect(text).toHaveProperty("value", "");
  expect(document.activeElement).toBe(text);
  await user.click(screen.getByText("Gerätetext übernehmen"));
  expect(text).toHaveProperty("value", "1-146");
  await user.click(screen.getByText("Rückgängig"));
  expect(text).toHaveProperty("value", "");
  await user.click(screen.getByText("Wiederholen"));
  expect(text).toHaveProperty("value", "1-146");
});

test("FA-708: neuen Objekttext übernehmen und eigenen Alarm behalten", async () => {
  const user = userEvent.setup();
  const view = render(<Example />);
  fireEvent.change(screen.getByLabelText("Text individuell am Objekt"), {
    target: { value: "Nord" },
  });
  fireEvent.change(screen.getByLabelText("Alarmdefinition"), { target: { value: "Alarm" } });
  view.rerender(<Example remote />);
  expect(screen.getByRole("group", { name: /Konflikt/ }).textContent).toContain("West");
  await user.click(screen.getByText("Neuen übernehmen"));
  expect(screen.getByLabelText("Text individuell am Objekt")).toHaveProperty("value", "West");
  expect(screen.getByLabelText("Alarmdefinition")).toHaveProperty("value", "Alarm");
  view.rerender(<Example remote editable={false} />);
  expect(screen.queryByRole("textbox")).toBeNull();
});

test("FA-506/510/511: Rechte für GMS und Ausführung, Fremdsperre und fehlende HW-Punkte", async () => {
  const user = userEvent.setup();
  const view = render(<Example />);
  const gms = screen.getByRole("switch", { name: "GMS sichtbar" });
  await user.click(gms);
  expect(gms).toHaveProperty("checked", false);
  expect(screen.getByText(/Vorlage · Ja · abweichend/)).toBeDefined();
  await user.click(screen.getByText("GMS wie Vorlage"));
  expect(gms).toHaveProperty("checked", true);
  expect(screen.queryByLabelText("Objekt-BMK")).toBeNull();
  view.rerender(<Example editable={false} execution />);
  expect(screen.queryByRole("switch")).toBeNull();
  await user.type(screen.getByLabelText("Objekt-BMK"), "Y1");
  await user.type(screen.getByLabelText("Bemerkung"), "Nord");
  view.rerender(<Example editable={false} execution blocked="Fremdsperre" />);
  expect(screen.queryByRole("textbox")).toBeNull();
  view.rerender(<Example editable={false} execution hardware={false} />);
  expect(screen.queryByLabelText("Objekt-BMK")).toBeNull();
  expect(screen.getByLabelText("Bemerkung")).toHaveProperty("value", "Nord");
});
