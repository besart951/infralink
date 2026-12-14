import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { devicesKey } from "../../api/device-queries.ts";
import { ObjectList } from "./ObjectList.tsx";

afterEach(cleanup);
test("FA-552: Treffer auf Seite zwei öffnet das richtige Objekt und erhält Fokus und Position", () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  for (const offset of [0, 200]) {
    client.setQueryData([...devicesKey("t", "c"), "objects", { q: "Vtl", offset, limit: 200 }], {
      total: 201,
      rows: [
        {
          id: "o" + offset,
          fieldDeviceId: "d" + offset,
          objectName:
            offset === 200 ? "B015_228_2111_BAA_R03Vtl14_AI01" : "B015_228_2111_BAA_R03Vtl13_AI01",
          type: "AI",
          address: 1,
          description: "Messwert",
          overrides: [],
          hwPoints: {},
        },
        ...(offset
          ? []
          : [
              {
                id: "extra",
                fieldDeviceId: "d0",
                objectName: "B015_228_2111_BAA_R03Vtl12_AI01",
                type: "AI",
                address: 2,
                description: "Messwert",
                overrides: [],
                hwPoints: {},
              },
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
      {
        id: "o",
        fieldDeviceId: "d",
        objectName: "B015_228_2111_BAA_R03Vtl14_AI01",
        type: "AI",
        address: 1,
        description: "Messwert",
        overrides: [],
        hwPoints: {},
      },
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
