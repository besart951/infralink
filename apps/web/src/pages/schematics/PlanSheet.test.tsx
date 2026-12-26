import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { Toaster } from "../../feedback/toaster.tsx";
import { PlanEditorPage } from "./PlanEditorPage.tsx";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { newPosition } from "./plan-edit.ts";
import { PlanSheet } from "./PlanSheet.tsx";

vi.mock("./pdf-loader.ts", () => ({
  openPdf: () => ({ promise: Promise.resolve(setup()), destroy: vi.fn() }),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly notify: (
        entries: Array<{ contentRect: { width: number; height: number } }>,
      ) => void;
      constructor(
        notify: (entries: Array<{ contentRect: { width: number; height: number } }>) => void,
      ) {
        this.notify = notify;
      }
      observe() {
        this.notify([{ contentRect: { width: 800, height: 600 } }]);
      }
      disconnect() {}
    },
  );
  const getPage = vi.fn().mockResolvedValue({
    getViewport: () => ({ width: 800, height: 600 }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
  });
  return { getPage };
}

test("FA-804 T-18 · Pfeiltaste auf Seite 2 übergibt nur die speicherbare Position und neue Koordinaten", async () => {
  const pdf = setup();
  const start = newPosition(1, { x: 0.1, y: 0.2 });
  const target = newPosition(2, { x: 0.5, y: 0.25 });
  const move = vi.fn();
  const page = { capacity: null, note: "" };
  render(
    <PlanSheet
      pdf={pdf}
      page={2}
      zoom={1}
      marks
      editable
      drawing={{ pages: [page, page], rooms: [], zones: [], positions: [start, target] }}
      mode={undefined}
      select={vi.fn()}
      selection={{ kind: "overview" }}
      click={vi.fn()}
      move={move}
    />,
  );
  const marker = await screen.findByRole("button", { name: "02 · Neue Position" });
  fireEvent.keyDown(marker, { key: "ArrowRight" });
  expect(move).toHaveBeenCalledExactlyOnceWith(target.id, { x: 0.501, y: 0.25 });
});

test("FA-804 · Eckpunkte für einen Planraum per Tastatur setzen", async () => {
  const pdf = setup();
  const click = vi.fn();
  render(
    <PlanSheet
      pdf={pdf}
      page={1}
      zoom={1}
      editable
      marks
      mode={{ kind: "room", points: [] }}
      drawing={{ pages: [{ capacity: null, note: "" }], positions: [], zones: [], rooms: [] }}
      click={click}
      move={vi.fn()}
      select={vi.fn()}
      selection={{ kind: "overview" }}
    />,
  );
  const target = await screen.findByRole("button", { name: /Punkt im Plan setzen/ });
  fireEvent.keyDown(target, { key: "ArrowUp", shiftKey: true });
  fireEvent.click(target, { detail: 0 });
  fireEvent.keyDown(target, { key: "ArrowLeft" });
  fireEvent.click(target, { detail: 0 });
  expect(click).toHaveBeenNthCalledWith(1, { x: 0.5, y: 0.4 });
  expect(click).toHaveBeenNthCalledWith(2, { x: 0.49, y: 0.4 });
});

test("FA-708 · Eine Ziehbewegung über ein Live-Update hinweg behält die Ausgangsversion und ändert nur den Ort", async () => {
  const pdf = setup();
  const p = newPosition(1, { x: 0.2, y: 0.2 });
  const initial = vi.fn(),
    latest = vi.fn();
  const sheet = (bmk: string, move: typeof initial) => (
    <PlanSheet
      pdf={pdf}
      page={1}
      zoom={1}
      marks
      editable
      drawing={{
        pages: [{ capacity: null, note: "" }],
        rooms: [],
        zones: [],
        positions: [{ ...p, bmk }],
      }}
      mode={undefined}
      select={vi.fn()}
      selection={{ kind: "overview" }}
      click={vi.fn()}
      move={move}
    />
  );
  const { rerender } = render(sheet("V1", initial));
  const marker = await screen.findByRole("button", { name: /V1/ });
  const node = marker.closest(".plan-sheet");
  if (!node) {
    throw new Error("Plan nicht gefunden");
  }
  Object.defineProperties(node, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
  Object.defineProperties(marker, {
    hasPointerCapture: { value: () => true },
    setPointerCapture: { value: () => {} },
  });
  fireEvent.pointerDown(marker, {
    isPrimary: true,
    pointerId: 1,
    button: 0,
    clientX: 40,
    clientY: 80,
  });
  rerender(sheet("V2", latest));
  fireEvent.pointerUp(marker, {
    isPrimary: true,
    pointerId: 1,
    button: 0,
    clientX: 120,
    clientY: 80,
  });
  expect(latest).not.toHaveBeenCalled();
  expect(initial).toHaveBeenCalledExactlyOnceWith(p.id, { x: expect.closeTo(0.3), y: 0.2 });
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });

test("T-18 FA-804 FA-806 · Markierung sperrt Übernahme und bewahrt angefangene Umrisse beim internen Seitenwechsel", async () => {
  const drawing = {
    pages: [
      { capacity: null, note: "" },
      { capacity: 450, note: "" },
    ],
    positions: [newPosition(1, { x: 0.6, y: 0.6 })],
    rooms: [
      {
        id: "r",
        name: "Nord",
        page: 1,
        supply: null,
        extract: null,
        outline: [
          { x: 0.2, y: 0.2 },
          { x: 0.2, y: 0.5 },
          { x: 0.5, y: 0.2 },
        ],
      },
    ],
    zones: [],
  };
  const plan = {
    drawing,
    version: 1,
    id: "s",
    fileName: "Plan.pdf",
    revision: {
      status: "active",
      seriesId: "series",
      number: "N1",
      title: "Lüftung",
      trade: "",
      index: "A",
      updatedAt: "2026-12-20T00:00:00Z",
    },
    initialDrawing: null,
    cases: [],
    links: [],
    canEdit: true,
    canReadHistory: true,
  };
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
  Element.prototype.scrollIntoView ??= vi.fn();
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (request: Request) =>
    Response.json(request.url?.endsWith("/schematics/s") ? plan : null),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: "/m/$tenantId/projekte/$projectId/plaene/$planId",
    component: PlanEditorPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ["/m/t/projekte/p/plaene/s"] }),
  });
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <RouterProvider router={router} />
      </Toaster>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "01 · Neue Position" }));
  fireEvent.click(button("Verschieben"));
  expect(screen.queryByRole("button", { name: "Gerät zuordnen" })).toBeNull();
  fireEvent.click(button("Abbrechen"));
  fireEvent.click(button("Planraum 01 · Nord"));
  fireEvent.click(button("Umriss neu zeichnen"));
  fireEvent.click(button(/Punkt im Plan setzen/));
  const selector = screen.getByLabelText("Planseite");
  const changePage = () => fireEvent.change(selector, { target: { value: "2" } });
  changePage();
  fireEvent.click(button("Weiterzeichnen"));
  expect(screen.getByText(/1 gesetzt/)).toBeTruthy();
  expect(screen.getByRole("img", { name: "Originalplan, Seite 1" })).toBeTruthy();
  changePage();
  fireEvent.click(button("Eckpunkte verwerfen"));
  expect(await screen.findByRole("img", { name: "Originalplan, Seite 2" })).toBeTruthy();
  expect(button("Alle speichern").hasAttribute("disabled")).toBe(true);
});
