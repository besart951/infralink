import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { Explorer } from "./Explorer.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const cabinet = {
  cabinetId: "c",
  canOpenObjectLists: true,
  number: "228 1111 00",
  cabinetName: "Zentrale",
  groupName: "Busgate Süd",
  iws: "B15",
  deviceName: null,
  gaDevice: null,
  description: "",
  ipAddress: "",
};
const sps = {
  ...cabinet,
  gaDevice: "BAA",
  deviceName: "B015_228_1111_BAA",
  description: "Zuluft",
  ipAddress: "192.0.2.1",
};
function renderExplorer(canOpenObjectLists = true) {
  const urls: Array<URL> = [];
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname === "/projects") {
      return Response.json([{ id: "p", name: "Umbau", status: "open" }]);
    }
    if (url.pathname === "/structure/search") {
      urls.push(url);
      const entries = url.searchParams.has("projectId")
        ? []
        : url.searchParams.get("q") === "BAA"
          ? [{ ...sps, canOpenObjectLists }]
          : [cabinet];
      return Response.json({ total: entries.length, entries });
    }
    return Response.json([
      {
        id: "g",
        number: 228,
        name: "Busgate Süd",
        sector: "Nord",
        iwsCodes: [{ id: "b", letter: "B", number: 15 }],
        counts: { fieldDevices: 0, objects: 0 },
      },
    ]);
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const router = createRouter({
    routeTree: createRootRoute({ component: () => <Explorer tenantId="t" /> }),
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return urls;
}
test("FA-201, FA-302: Suche behält den Pfad, trennt Projekte und verwirft veraltete Treffer", async () => {
  const urls = renderExplorer();
  const input = await screen.findByRole("searchbox");
  await screen.findByRole("treeitem", { name: /Busgate Süd.*Sektor Nord/ });
  fireEvent.change(input, { target: { value: "BA" } });
  fireEvent.change(input, { target: { value: "BAA" } });
  const link = await screen.findByRole("link", { name: /B015_228_1111_BAA/ });
  expect(link.textContent).toContain("192.0.2.1");
  expect(link.textContent).toContain("228 1111 00");
  expect(decodeURI(link.getAttribute("href") ?? "")).toBe("/m/t/anlagen/228/1111 00/BAA");
  expect(urls.map((url) => url.searchParams.get("q"))).toEqual(["BAA"]);
  fireEvent.change(screen.getByRole("combobox", { name: "Projekt" }), { target: { value: "p" } });
  expect(screen.queryByRole("link")).toBeNull();
  await screen.findByText("Keine Treffer");
  expect(urls.at(-1)?.searchParams.get("projectId")).toBe("p");
  fireEvent.change(input, { target: { value: "" } });
  await screen.findByRole("treeitem", { name: /Busgate Süd/ });
  expect(screen.queryByText("Keine Treffer")).toBeNull();
});
test("FA-302: Ein GA-Treffer ohne offenes Projekt öffnet die lesbare Schrankansicht", async () => {
  renderExplorer(false);
  const input = await screen.findByRole("searchbox");
  fireEvent.change(input, { target: { value: "BAA" } });
  const link = await screen.findByRole("link", { name: /B015_228_1111_BAA/ });
  expect(link.getAttribute("href")).toBe("/m/t/schraenke/c");
  expect(link.textContent).toContain("Zum Schaltschrank");
});

test("FA-551: Schrank per Link, Gruppenbegriff bleibt im Baum bedienbar", async () => {
  renderExplorer();
  const input = await screen.findByRole("searchbox");
  fireEvent.change(input, { target: { value: "Zentrale" } });
  await waitFor(() =>
    expect(screen.getByRole("link", { name: /Zentrale/ }).getAttribute("href")).toBe(
      "/m/t/schraenke/c",
    ),
  );
  fireEvent.change(input, { target: { value: "Busgate Süd" } });
  expect(screen.queryByRole("link")).toBeNull();
  await screen.findByRole("treeitem", { name: /Busgate Süd/ });
});
