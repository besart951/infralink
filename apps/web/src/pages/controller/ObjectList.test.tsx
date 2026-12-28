import { ObjectFlagFilters } from "./ObjectFlagFilters.tsx";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { devicesKey } from "../../api/device-queries.ts";
import { object } from "./device.fixture.ts";
import { ObjectList } from "./ObjectList.tsx";

afterEach(cleanup);
test("FA-552: Treffer auf Seite zwei öffnet das richtige Objekt und erhält Fokus und Position", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  for (const offset of [0, 200]) {
    client.setQueryData([...devicesKey("t", "c"), "objects", { q: "Vtl", offset, limit: 200 }], {
      total: 201,
      rows: [
        object({
          id: "o" + offset,
          fieldDeviceId: "d" + offset,
          objectName:
            offset === 200 ? "B015_228_2111_BAA_R03Vtl14_AI01" : "B015_228_2111_BAA_R03Vtl13_AI01",
          type: "AI",
          address: 1,
          description: "Messwert",
          hwPoints: { DO: 0, DI: 0, AO: 0, AI: 1 },
        }),
        ...(offset
          ? []
          : [
              object({
                id: "extra",
                fieldDeviceId: "d0",
                objectName: "B015_228_2111_BAA_R03Vtl12_AI01",
                type: "AI",
                address: 2,
                description: "Messwert",
                hwPoints: { DO: 0, DI: 0, AO: 0, AI: 1 },
              }),
            ]),
      ],
    });
  }
  const source = document.createElement("input");
  document.body.append(source);
  source.focus();
  const open = vi.fn();
  const view = (hidden: boolean) => (
    <QueryClientProvider client={client}>
      <main className="app-main">
        <ObjectList
          focusFrom={source}
          filter={{ q: "Vtl" }}
          tenantId="t"
          controllerId="c"
          onBulk={undefined}
          onOpen={open}
          hidden={hidden}
        />
      </main>
    </QueryClientProvider>
  );
  const result = render(view(false));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: /Öffnen .*Vtl13_AI01/ }));
  const help = screen.getByRole("button", { name: /Details zu .*Vtl13_AI01/ });
  const hint = document.getElementById(help.getAttribute("aria-describedby") ?? "");
  expect(hint?.textContent).toContain("P · Planer (Phase 3)");
  expect(hint?.textContent).toContain("AI · Analogeingang");
  const first = document.activeElement;
  const another = screen.getByRole("button", { name: /Öffnen .*Vtl12_AI01/ });
  fireEvent.click(another);
  result.rerender(view(true));
  source.focus();
  result.rerender(view(false));
  expect(document.activeElement).toBe(first);
  source.remove();
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  const button = screen.getByRole("button", { name: /Öffnen .*Vtl14_AI01/ });
  const main = screen.getByRole("main");
  main.scrollTop = 355;
  button.focus();
  fireEvent.click(button);
  expect(open).toHaveBeenCalledWith({ deviceId: "d200", objectId: "o200" });
  result.rerender(view(true));
  button.blur();
  main.scrollTop = 0;
  result.rerender(view(false));
  expect(document.activeElement).toBe(button);
  expect(main.scrollTop).toBe(355);
  expect(screen.getByText("Seite 2 von 2")).toBeDefined();
  // Die letzte Zeile passt nach dem Speichern nicht mehr zum Filter.
  fireEvent.click(button);
  result.rerender(view(true));
  client.setQueryData([...devicesKey("t", "c"), "objects", { q: "Vtl", offset: 200, limit: 200 }], {
    total: 200,
    rows: [],
  });
  result.rerender(view(false));
  expect(screen.getByRole("button", { name: /Öffnen .*Vtl13_AI01/ })).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Suchergebnisse" }));
});

test("FA-552: Letzter Treffer entfällt im Detail, die leere Suche erhält bei Rückkehr Fokus", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const key = [...devicesKey("t", "c"), "objects", { q: "Vtl", offset: 0, limit: 200 }];
  client.setQueryData(key, {
    total: 1,
    rows: [
      object({
        id: "o",
        fieldDeviceId: "d",
        objectName: "B015_228_2111_BAA_R03Vtl14_AI01",
        type: "AI",
        address: 1,
        description: "Messwert",
        hwPoints: { DO: 0, DI: 0, AO: 0, AI: 1 },
      }),
    ],
  });
  const view = (hidden: boolean) => (
    <QueryClientProvider client={client}>
      <ObjectList
        filter={{ q: "Vtl" }}
        tenantId="t"
        controllerId="c"
        onBulk={undefined}
        onOpen={vi.fn()}
        hidden={hidden}
      />
    </QueryClientProvider>
  );
  const result = render(view(false));
  fireEvent.click(screen.getByRole("button", { name: /Öffnen/ }));
  client.setQueryData(key, { total: 0, rows: [] });
  result.rerender(view(true));
  expect(screen.queryByRole("region")).toBeNull();
  result.rerender(view(false));
  expect(screen.getByText("Keine Objekte")).toBeDefined();
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Suchergebnisse" }));
});

function setup(total = 4, minimal = false) {
  const db = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const rows = [1, 2, 3, 4].map((address) =>
    object({
      id: String(address),
      version: address,
      type: "AV",
      address,
      objectName: "Test" + address,
      description: "Ventil",
      hwPoints: { DO: 0, DI: 0, AO: 0, AI: 0 },
    }),
  );
  const bulk = vi.fn();
  const view = (q: string, edit = true) => {
    for (const offset of [0, 200]) {
      db.setQueryData([...devicesKey("t", "c"), "objects", { q, offset, limit: 200 }], {
        total,
        rows,
      });
    }
    return (
      <QueryClientProvider client={db}>
        <ObjectList
          hidden={false}
          onOpen={vi.fn()}
          tenantId="t"
          controllerId="c"
          filter={{ q }}
          onBulk={edit ? bulk : undefined}
          columns={minimal ? ["NC", "BACnet Object Name"] : undefined}
        />
      </QueryClientProvider>
    );
  };
  const { rerender } = render(view("a"));
  return {
    db,
    rows,
    refresh: () =>
      db.setQueryData([...devicesKey("t", "c"), "objects", { q: "a", offset: 0, limit: 200 }], {
        total,
        rows: rows.map((row) => ({ ...row, version: row.version + 1 })),
      }),
    user: userEvent.setup(),
    bulk,
    filter: (q: string, edit = true) => rerender(view(q, edit)),
  };
}
test("FA-552, NFA-102 · Die neue Seitenzahl und der Bereich erscheinen erst mit den neuen Treffern", async () => {
  const { db, rows } = setup(204);
  const key = [...devicesKey("t", "c"), "objects", { q: "a", offset: 200, limit: 200 }];
  db.removeQueries({ queryKey: key, exact: true });
  const online = onlineManager.isOnline();
  try {
    onlineManager.setOnline(false);
    const list = screen.getByRole("region", { name: "Gefilterte Objekte" });
    list.scrollTop = 142;
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    expect(screen.queryByText("Seite 2 von 2")).toBeNull();
    expect(screen.queryByText("201–204 von 204 Objekten")).toBeNull();
    expect(screen.getByText("Seite 2 wird geladen …")).toBeDefined();
    expect(screen.getByText("Objekte werden geladen …")).toBeDefined();
    expect(screen.getByRole("button", { name: "Alle bearbeiten …" }).hasAttribute("disabled")).toBe(
      true,
    );
    expect(screen.queryByRole("button", { name: "Öffnen Test1" })).toBeNull();
    db.setQueryData(key, {
      total: 204,
      rows: rows.map((row) => ({ ...row, objectName: row.objectName + "-neu" })),
    });
    expect(await screen.findByRole("button", { name: "Öffnen Test1-neu" })).toBeDefined();
    expect(screen.getByText("Seite 2 von 2")).toBeDefined();
    expect(screen.getByText("201–204 von 204 Objekten")).toBeDefined();
    expect(screen.getByRole("region", { name: "Gefilterte Objekte" }).scrollTop).toBe(0);
  } finally {
    cleanup();
    db.clear();
    onlineManager.setOnline(online);
  }
});

test("FA-552 · Bereich und Massenänderung verwenden Schweizer Tausendertrennzeichen", () => {
  setup(20_000);
  // Je nach ICU-Version wird der Schweizer Apostroph gerade oder typografisch gesetzt.
  const total = (20_000).toLocaleString("de-CH");
  expect(total).toMatch(/^20['’]000$/);
  expect(screen.getByText(`1–200 von ${total} Objekten`)).toBeDefined();
  expect(screen.getByRole("button", { name: `Alle ${total} bearbeiten …` })).toBeDefined();
});

const box = (n: number) => screen.getByRole("checkbox", { name: "Auswählen Test" + n });
test("FA-514: Bereiche mit Maus und Tastatur markieren, nur die Auswahl übergeben", async () => {
  const { user, bulk } = setup();
  await user.click(box(1));
  await user.keyboard("{Shift>}");
  await user.click(box(3));
  await user.keyboard("{/Shift}");
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
  await user.click(screen.getByRole("button", { name: "Auswahl löschen" }));
  box(3).focus();
  await user.keyboard("[Space]");
  box(4).focus();
  await user.keyboard("{Shift>}[Space]{/Shift}");
  await user.click(screen.getByRole("button", { name: /Auswahl bearbeiten/ }));
  expect(bulk).toHaveBeenCalledWith(
    4,
    expect.objectContaining({
      entries: new Map([
        ["3", 3],
        ["4", 4],
      ]),
    }),
  );
});
test("FA-514: Live-Änderungen sperren die Auswahl bis zur erneuten Markierung", async () => {
  const { user, refresh, bulk } = setup();
  await user.click(box(2));
  refresh();
  await screen.findByRole("alert");
  await user.click(screen.getByRole("button", { name: /Auswahl bearbeiten/ }));
  expect(bulk).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Auswahl löschen" }));
  await user.click(box(2));
  await user.click(screen.getByRole("button", { name: /Auswahl bearbeiten/ }));
  expect(bulk).toHaveBeenCalledWith(4, expect.objectContaining({ entries: new Map([["2", 3]]) }));
});
test("FA-514: Filter und Seite leeren die Auswahl, Leser sehen keine Auswahl", async () => {
  const { user, filter } = setup(204);
  await user.click(box(2));
  await user.click(screen.getByRole("button", { name: "Weiter" }));
  expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
  await user.click(box(3));
  filter("b");
  expect(screen.queryAllByRole("checkbox", { checked: true })).toHaveLength(0);
  filter("b", false);
  expect(screen.queryByRole("checkbox")).toBeNull();
});

test("FA-552 #138: Objekt und Aktionen bleiben ohne Description erreichbar", async () => {
  const { user } = setup(4, true);
  expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
    "NC",
    "BACnet Object Name",
  ]);
  expect(screen.getByText("Test1")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Öffnen Test1" })).toBeTruthy();
  await user.click(box(1));
  expect(screen.getByText("1 von 4 ausgewählt")).toBeTruthy();
});

test("FA-552 · die Zähler beziehen sich auf die gefilterten Objekte, auch bei aktivem zweitem Filter", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const filter = { q: "Vtl", mstpDeviceId: "direct", deviation: true };
  for (const [extra, total] of [
    [{}, 7],
    [{ errors: true }, 0],
  ] as const) {
    client.setQueryData(
      [...devicesKey("t", "c"), "objects", { ...filter, ...extra, offset: 0, limit: 1 }],
      { total, rows: [] },
    );
  }
  const change = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <ObjectFlagFilters tenantId="t" controllerId="c" filter={filter} onChange={change} />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Abweichungen (7)", pressed: true }));
  expect(change).toHaveBeenLastCalledWith({ deviation: undefined });
  await user.click(screen.getByRole("button", { name: "Fehler (0)", pressed: false }));
  expect(change).toHaveBeenLastCalledWith({ errors: true });
});
