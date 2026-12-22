import type { paths } from "@infralink/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../feedback/toaster.tsx";
import { CabinetPage } from "./CabinetPage.tsx";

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

function renderCabinet(canOpenObjectLists: boolean, canEdit = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const counts = { fieldDevices: 0, objects: 0 };
  const cabinet = {
    id: "c",
    name: "Verteilung",
    number: "228 1111 00",
    numberStatus: "confirmed",
    counts,
    firstPlant: 1111,
    roomNumber: "1-125",
    canEdit,
    canOpenObjectLists,
    buildingGroup: { number: 228, name: "Busgate Süd", sector: "Betrieb" },
    iwsCode: { letter: "B", number: 15 },
    importIssue: null,
    importRemark: null,
    remark: null,
    plants: [],
    controllers: [
      {
        id: "b",
        letter: "B",
        deviceName: "B015_228_1111_BAA",
        deviceInstance: 1_501_228,
        description: "Zuluft West",
        location: "B15 1-125",
        ipAddress: "",
        plantIds: [],
        canEditStructure: canEdit,
        counts,
        mstpDevices: [{ id: "m", gaDevice: "BBA", name: "Raumregler", counts }],
      },
    ],
  };
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (request: Request) =>
    Response.json(new URL(request.url).pathname === "/cabinets/c" ? cabinet : []),
  );
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: "/m/$tenantId/schraenke/$cabinetId",
    component: CabinetPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ["/m/t/schraenke/c"] }),
  });
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <RouterProvider router={router} />
      </Toaster>
    </QueryClientProvider>,
  );
  return client;
}
test("FA-302: Bei Zugang nur über abgeschlossene Projekte bleiben Stammdaten sichtbar und Objektlisten geschlossen", async () => {
  renderCabinet(false);
  const table = within(await screen.findByRole("region", { name: "SPS-Controller" }));
  expect(table.getByText("BAA")).toBeTruthy();
  expect(table.getByText("BBA")).toBeTruthy();
  expect(table.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("button", { name: "B5 exportieren" })).toBeNull();
  expect(screen.getByText(/Objektlisten.*offenen Projekt/)).toBeTruthy();
});

test("FA-201, FA-207, FA-209: Sektor, SPS-Beschreibung, technische Kennung und Busname bleiben getrennt", async () => {
  renderCabinet(true);
  const table = within(await screen.findByRole("region", { name: "SPS-Controller" }));
  expect(screen.getByText("228 Busgate Süd")).toBeTruthy();
  expect(screen.getByText("Sektor:")).toBeTruthy();
  expect(screen.getByText("Betrieb")).toBeTruthy();
  expect(table.getByRole("columnheader", { name: "SPS-Beschreibung" })).toBeTruthy();
  expect(table.getByText("Zuluft West")).toBeTruthy();
  expect(table.getByText("Einbauort B15 1-125")).toBeTruthy();
  const bus = table.getByRole("row", { name: /MS\/TP-Gerät BBA Raumregler/ });
  expect(within(bus).getByText("MS/TP an BAA")).toBeTruthy();
  expect(within(bus).getByText(/davon 0 FG/)).toBeTruthy();
  expect(within(bus).queryByText("Zuluft West")).toBeNull();
  expect(table.getByText("B015_228_1111_BAA")).toBeTruthy();
  expect(
    table.getByRole("link", { name: "MS/TP-Gerät BBA Raumregler" }).getAttribute("href"),
  ).toContain("/BBA");
  expect(table.getByRole("button", { name: "Kopfdaten BAA" })).toBeTruthy();
  expect(table.queryByRole("button", { name: /umbenennen|verschieben|löschen/i })).toBeNull();
});

test("FA-554, FA-708 #233–235: Ein vorübergehender Abruffehler erhält den Dialog, bei Rechteentzug verschwinden die Daten", async () => {
  const client = renderCabinet(true, true);
  fireEvent.click(await screen.findByRole("button", { name: "MS/TP-Gerät bei BAA anlegen" }));
  const field = screen.getByRole("textbox", { name: /Bezeichnung/ });
  fireEvent.change(field, { target: { value: "West" } });
  for (const status of [503, 403]) {
    vi.stubGlobal("fetch", async () =>
      Response.json({ code: "UNAVAILABLE", message: "Fehler" }, { status }),
    );
    await client.invalidateQueries({ predicate: (q) => q.queryKey.includes("cabinet") });
    await screen.findByText("Konnte nicht geladen werden");
    if (status === 503) {
      expect(screen.getByDisplayValue("West")).toBeTruthy();
    } else {
      await waitFor(() => expect(screen.queryByDisplayValue("West")).toBeNull());
      expect(screen.queryByText("BBA")).toBeNull();
    }
  }
});

test("FA-202, FA-203 #240: Anlagenstandort nur bewusst aus dem Schrank übernehmen", async () => {
  renderCabinet(true, true);
  fireEvent.click(await screen.findByRole("button", { name: "Anlegen einer Anlage" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: /Nummer selbst eingeben/ }));
  fireEvent.change(dialog.getByRole("textbox", { name: /Anlagecode/ }), {
    target: { value: "1721" },
  });
  const place = dialog.getByRole<HTMLInputElement>("textbox", { name: "Anlagenstandort" });
  expect(place.value).toBe("");
  fireEvent.click(dialog.getByRole("button", { name: "Übernehmen (Schrankstandort 1-125)" }));
  expect(place.value).toBe("1-125");
  expect(document.activeElement).toBe(place);
  fireEvent.change(place, { target: { value: "0-221B" } });
  expect(place.value).toBe("0-221B");
  expect(dialog.queryByRole("button", { name: /Schrankstandort/ })).toBeNull();
});

test("FA-205 PR-01 #244 · Leerer Medienschrank nennt den tatsächlich freien Buchstaben", async () => {
  const client = renderCabinet(true, true);
  await screen.findByRole("button", { name: "Kopfdaten BAA" });
  type Detail = paths["/cabinets/{id}"]["get"]["responses"][200]["content"]["application/json"];
  client.setQueriesData<Detail>(
    { predicate: (q) => q.queryKey.includes("cabinet") },
    (before) =>
      before && {
        ...before,
        controllers: [],
        number: "228 6500.02",
        firstPlant: 6500,
        controllerSuggestion: {
          letter: "B",
          deviceName: "B015_228_6500_BAA",
          deviceInstance: 1_501_228,
          instanceTaken: true,
        },
      },
  );
  expect(await screen.findByText(/Nächste freie Kennung.*BAA/)).toBeTruthy();
  expect(screen.queryByText(/erhält den Buchstaben A/)).toBeNull();
});
