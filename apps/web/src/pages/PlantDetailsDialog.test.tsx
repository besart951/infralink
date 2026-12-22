import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../feedback/toaster.tsx";
import { expectAccessible } from "../test/accessibility.ts";
import { PlantDetailsDialog } from "./PlantDetailsDialog.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
});
const imported = {
  id: "p",
  version: 5,
  name: "Raumregelung",
  number: "228 2111",
  roomNumber: "1-125",
  remark: "Alt",
  importRemark: "Angabe aus Excel",
  importIssue: null,
  fromPlantDatabase: true,
};
function view(client: QueryClient, plant: typeof imported, canEdit = true) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <PlantDetailsDialog tenantId="t" plant={plant} canEdit={canEdit} onClose={() => {}} />
      </Toaster>
    </QueryClientProvider>
  );
}
test.each([true, false])(
  "FA-202 #234: Lokale Notiz ist getrennt von den Stammdaten (Import %s)",
  async (fromPlantDatabase) => {
    const bodies: Array<unknown> = [];
    vi.stubGlobal("fetch", async (request: Request) => {
      bodies.push(await request.json());
      return Response.json(imported);
    });
    const { container } = render(view(new QueryClient(), { ...imported, fromPlantDatabase }));
    const field = screen.getByRole("textbox", { name: "Lokale Notiz" });
    const save = screen.getByRole<HTMLButtonElement>("button", { name: "Speichern" });
    expect(save.disabled).toBe(true);
    const data = { name: "Raumregelung Ost", roomNumber: "1-126" };
    if (fromPlantDatabase) {
      expect(screen.getAllByRole("textbox")).toHaveLength(1);
      expect(screen.getByText("1-125")).toBeTruthy();
      expect(screen.getByText("Angabe aus Excel")).toBeTruthy();
    } else {
      fireEvent.change(screen.getByRole("textbox", { name: /Bezeichnung/ }), {
        target: { value: data.name },
      });
      fireEvent.change(screen.getByRole("textbox", { name: /Anlagenstandort/ }), {
        target: { value: data.roomNumber },
      });
    }
    fireEvent.change(field, { target: { value: " Prüfen " } });
    await expectAccessible(container);
    fireEvent.click(save);
    const note = { version: 5, remark: "Prüfen" };
    await waitFor(() => expect(bodies).toEqual([fromPlantDatabase ? note : { ...note, ...data }]));
  },
);
test("FA-202, FA-708 #234: Ein Folgeimport überschreibt den Notizentwurf nicht, schreibgeschützte Rollen lesen die Notiz", () => {
  const client = new QueryClient();
  const { rerender } = render(view(client, imported));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Entwurf" } });
  const newer = { ...imported, version: 6, roomNumber: "1-126", remark: "Neuer Stand" };
  rerender(view(client, newer));
  expect(screen.getByDisplayValue("Entwurf")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Speichern" }).disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("geändert");
  fireEvent.click(screen.getByRole("button", { name: "Neuen übernehmen" }));
  expect(screen.getByText("1-126")).toBeTruthy();
  expect(screen.getByDisplayValue("Neuer Stand")).toBeTruthy();
  rerender(view(client, newer, false));
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByText("Neuer Stand")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Speichern" })).toBeNull();
});

test("PR-05, FA-708 #234: Warnung blockiert nicht, der Notizkonflikt betrifft nur das eigene Feld", async () => {
  const client = new QueryClient();
  const plant = { ...imported, fromPlantDatabase: false };
  const { rerender } = render(view(client, plant));
  const bodies: Array<unknown> = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.push(await request.json());
    return Response.json(imported);
  });
  fireEvent.change(screen.getByRole("textbox", { name: /Bezeichnung/ }), {
    target: { value: "West, EG" },
  });
  expect(screen.getByText(/Punkt oder Komma/)).toBeTruthy();
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Speichern" });
  expect(save.disabled).toBe(false);
  fireEvent.change(screen.getByRole("textbox", { name: /Lokale Notiz/ }), {
    target: { value: "Meine Notiz" },
  });
  rerender(view(client, { ...plant, version: 6, remark: "Geändert", roomNumber: "1-128" }));
  expect(screen.getByDisplayValue("1-128")).toBeTruthy();
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Meins behalten" }));
  fireEvent.click(save);
  await waitFor(() =>
    expect(bodies).toEqual([
      { version: 6, name: "West, EG", roomNumber: "1-128", remark: "Meine Notiz" },
    ]),
  );
});

test("FA-202, FA-708 #234: Wird die Anlagedatenbank führend, bleibt die lokale Notiz erhalten", async () => {
  const client = new QueryClient();
  const { rerender } = render(view(client, { ...imported, fromPlantDatabase: false }));
  const bodies: Array<unknown> = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    bodies.push(await request.json());
    return Response.json(imported);
  });
  fireEvent.change(screen.getByRole("textbox", { name: /Bezeichnung/ }), {
    target: { value: "West" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: /Lokale Notiz/ }), {
    target: { value: "Offen" },
  });
  rerender(view(client, { ...imported, version: 6 }));
  expect(screen.getByText(/West/)).toBeTruthy();
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Speichern" });
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Stammdaten aus Excel übernehmen" }));
  fireEvent.click(save);
  await waitFor(() => expect(bodies).toEqual([{ version: 6, remark: "Offen" }]));
});

test("FA-554, FA-708 #234: Während des Speicherns sind Eingaben und Abbruch gesperrt, bei Fehler bleibt der Entwurf", async () => {
  let respond: ((value: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  vi.stubGlobal("fetch", () => pending);
  render(view(new QueryClient(), imported));
  const note = screen.getByRole("textbox");
  fireEvent.change(note, { target: { value: "Mein Stand" } });
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(note.matches(":disabled")).toBe(true));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Abbrechen" }).disabled).toBe(true);
  const dialog = screen.getByRole("dialog");
  expect(fireEvent(dialog, new Event("cancel", { cancelable: true }))).toBe(false);
  respond?.(Response.json({ message: "Fehler" }, { status: 409 }));
  await waitFor(() => expect(note.matches(":disabled")).toBe(false));
  expect(screen.getByDisplayValue("Mein Stand")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
  expect(screen.getByRole("button", { name: "Eingaben verwerfen" })).toBeTruthy();
});
