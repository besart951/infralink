import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../feedback/toaster.tsx";
import { expectAccessible } from "../test/accessibility.ts";
import { PlantRooms } from "./PlantRooms.tsx";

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
const room = {
  id: "r",
  kind: "R",
  code: "R03",
  index: 3,
  version: 1,
  name: "Zuluft 1-146",
  roomNumber: "Zuluft 1-146",
  numberConfirmed: false,
};
const first = {
  id: "first",
  version: 3,
  gaDevice: "BAA",
  tag: "R03Vtl14",
  mountingLocation: "G1 Küche 1-144",
  roomNumber: "1-142",
  textIndividual: "Decke 1-146",
  canEdit: true,
  lockedBy: null,
};
function openRooms(canEdit = true) {
  const client = new QueryClient();
  const bodies: Array<unknown> = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    if (request.method !== "GET") {
      bodies.push(await request.json());
      return Response.json({ ...room, numberConfirmed: true });
    }
    return Response.json(
      new URL(request.url).pathname === "/plants/p/rooms"
        ? [
            room,
            { ...room, id: "r13", code: "R13", index: 13 },
            { ...room, id: "z6", kind: "Z", code: "Z06", index: 6 },
          ]
        : [
            first,
            { ...first, id: "second", gaDevice: "BBA" },
            { ...first, id: "third", gaDevice: "CAA", canEdit: false, lockedBy: "Anna" },
          ],
    );
  });
  const { container } = render(
    <QueryClientProvider client={client}>
      <Toaster>
        <PlantRooms
          tenantId="t"
          plant={{ id: "p", number: "228 2111" }}
          canEdit={canEdit}
          onClose={() => {}}
        />
      </Toaster>
    </QueryClientProvider>,
  );
  return { client, bodies, container };
}

test("FA-210 #233: B5-Altwert ausdrücklich bestätigen und nur ausgewählte Geräte auf R03 korrigieren", async () => {
  const { bodies, container } = openRooms();
  fireEvent.click(await screen.findByRole("button", { name: "R03 prüfen" }));
  const suggestion = await screen.findByRole("button", { name: "1-146 übernehmen" });
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Raum-Nr./ }).value).toBe("");
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: /^Bezeichnung/ }).value).toBe("");
  fireEvent.click(suggestion);
  expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
  expect(screen.getAllByText("1-142")).toHaveLength(3);
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /CAA R03Vtl14/ }).disabled).toBe(
    true,
  );
  expect(screen.getByText(/Anna/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Alle auswählen" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /BBA R03Vtl14/ }));
  await expectAccessible(container);
  fireEvent.click(screen.getByRole("button", { name: "Alle speichern" }));
  await waitFor(() =>
    expect(bodies).toEqual([
      { version: 1, roomNumber: "1-146", name: "", devices: [{ id: "first", version: 3 }] },
    ]),
  );
});

test("FA-708 #233: Neue Version der Auswahl verlangt eine erneute Prüfung", async () => {
  const { client, bodies } = openRooms();
  fireEvent.click(await screen.findByRole("button", { name: "R03 prüfen" }));
  fireEvent.click(await screen.findByRole("button", { name: "1-146 übernehmen" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /BAA R03Vtl14/ }));
  client.setQueriesData({ predicate: (q) => q.queryKey.includes("r") }, () => [
    { ...first, version: 4 },
  ]);
  expect(await screen.findByText(/Auswahl erneut prüfen/)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Alle speichern" }).disabled).toBe(
    true,
  );
  expect(bodies).toEqual([]);
});

test("FA-210 #233: Räume und Zonen haben eigene Folgen, lesende Konten keine Aktionen", async () => {
  const { bodies } = openRooms();
  fireEvent.click(await screen.findByRole("button", { name: "Raum R14 anlegen" }));
  fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
  fireEvent.click(await screen.findByRole("button", { name: "Zone Z07 anlegen" }));
  fireEvent.change(screen.getByRole("textbox", { name: /^Raum-Nr./ }), {
    target: { value: "1-146" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: /^Bezeichnung/ }), {
    target: { value: "West" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
  await waitFor(() => expect(bodies).toEqual([{ kind: "Z", roomNumber: "1-146", name: "West" }]));
  cleanup();
  openRooms(false);
  await screen.findByText("R03");
  expect(screen.queryByRole("button", { name: /anlegen|prüfen|bearbeiten/i })).toBeNull();
});

test("FA-554, FA-708 #233: Abbruch bestätigen und einen Konflikt lösen, ohne die Bezeichnung zu verlieren", async () => {
  const { client, bodies } = openRooms();
  fireEvent.click(await screen.findByRole("button", { name: "R03 prüfen" }));
  fireEvent.click(await screen.findByRole("button", { name: "1-146 übernehmen" }));
  fireEvent.change(screen.getByRole("textbox", { name: /Bezeichnung/ }), {
    target: { value: "West" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /BAA R03Vtl14/ }));
  fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
  fireEvent.click(screen.getByRole("button", { name: "Weiter bearbeiten" }));
  expect(screen.getByDisplayValue("West")).toBeTruthy();
  client.setQueriesData({ predicate: (q) => q.queryKey.includes("p") }, () => [
    { ...room, version: 2, name: "", roomNumber: "1-148", numberConfirmed: true },
  ]);
  await screen.findByRole("group", { name: /Konflikt Raum-Nr/ });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Alle speichern" }).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "Neuen übernehmen" }));
  expect(screen.getByDisplayValue("1-148")).toBeTruthy();
  expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Alle speichern" }));
  await waitFor(() =>
    expect(bodies).toEqual([{ version: 2, name: "West", roomNumber: "1-148", devices: [] }]),
  );
});

test("FA-210, NFA-102 #233: Die Vorschau ist seitenweise bedienbar, die Auswahl gilt über alle Seiten", async () => {
  const { client, bodies } = openRooms();
  fireEvent.click(await screen.findByRole("button", { name: "R03 prüfen" }));
  fireEvent.click(await screen.findByRole("button", { name: "1-146 übernehmen" }));
  const list = Array.from({ length: 51 }, (_, index) => ({
    ...first,
    id: String(index),
    tag: "R03Vtl" + index,
  }));
  client.setQueriesData({ predicate: (q) => q.queryKey.includes("r") }, () => list);
  fireEvent.click(await screen.findByRole("button", { name: "Weiter" }));
  fireEvent.click(screen.getByRole("button", { name: "Alle auswählen" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /BAA R03Vtl50/ }));
  fireEvent.click(screen.getByRole("button", { name: "Alle speichern" }));
  await waitFor(() =>
    expect(bodies).toEqual([
      {
        version: 1,
        name: "",
        roomNumber: "1-146",
        devices: list.slice(0, 50).map(({ id, version }) => ({ id, version })),
      },
    ]),
  );
});

test("FA-210, FA-708 #233: Eine live geänderte Zielnummer verlangt eine neue Geräteauswahl", async () => {
  const { client, bodies } = openRooms();
  await screen.findByRole("button", { name: "R03 prüfen" });
  const confirmed = {
    ...room,
    version: 2,
    numberConfirmed: true,
    roomNumber: "1-146",
    name: "West",
  };
  client.setQueriesData({ predicate: (q) => q.queryKey.includes("p") }, () => [confirmed]);
  fireEvent.click(await screen.findByRole("button", { name: "R03 bearbeiten" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /BAA R03Vtl14/ }));
  client.setQueriesData({ predicate: (q) => q.queryKey.includes("p") }, () => [
    { ...confirmed, version: 3, roomNumber: "1-150" },
  ]);
  await screen.findByText(/Auswahl erneut prüfen/);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Alle speichern" }).disabled).toBe(
    true,
  );
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /BBA R03Vtl14/ }).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "Auswahl aufheben" }));
  fireEvent.click(screen.getByRole("checkbox", { name: /BBA R03Vtl14/ }));
  fireEvent.click(screen.getByRole("button", { name: "Alle speichern" }));
  await waitFor(() =>
    expect(bodies).toEqual([
      { version: 3, name: "West", roomNumber: "1-150", devices: [{ id: "second", version: 3 }] },
    ]),
  );
});

test("FA-210 #241 · Ein ungeprüfter B5-Altwert bleibt bei gleichem Vorschlag wählbar", async () => {
  const { client, bodies } = openRooms();
  fireEvent.click(await screen.findByRole("button", { name: "R03 prüfen" }));
  await screen.findByRole("button", { name: "1-146 übernehmen" });
  client.setQueriesData({ predicate: (q) => q.queryKey.includes("r") }, () => [
    { ...first, roomNumber: null, unverifiedRoomNumber: "1-146" },
    { ...first, id: "other", roomNumber: "1-146", tag: "R03Vtl15", unverifiedRoomNumber: null },
  ]);
  expect(await screen.findByText("1-146 · ungeprüft")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "1-146 übernehmen" }));
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "BAA R03Vtl15" }).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "BAA R03Vtl14" }));
  fireEvent.click(screen.getByRole("button", { name: "Alle speichern" }));
  await waitFor(() =>
    expect(bodies).toEqual([
      { version: 1, name: "", roomNumber: "1-146", devices: [{ id: "first", version: 3 }] },
    ]),
  );
});

test("FA-210 #242 · Montageort neben Gerätetext prüfen, ohne ihn als Nummer vorzuschlagen", async () => {
  openRooms();
  fireEvent.click(await screen.findByRole("button", { name: "R03 prüfen" }));
  await screen.findByRole("button", { name: "1-146 übernehmen" });
  expect(screen.getByText(/R03 ist das Kürzel/)).toBeTruthy();
  expect(screen.getAllByText(/G1 Küche 1-144/).length).toBeGreaterThan(0);
  expect(screen.getByRole("columnheader", { name: /Montageort/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "1-144 übernehmen" })).toBeNull();
});
