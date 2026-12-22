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
