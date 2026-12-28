import { afterEach, expect, test, vi } from "vite-plus/test";
import { act, cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { CHECKS } from "@infralink/domain";
import {
  start,
  target,
  authorizedPilot,
  comparison,
  proof,
  log,
} from "@infralink/domain/testing/pilot";
import { PilotPage } from "./PilotPage.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function openPilot(reply: () => Response) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(["session"], { user: { id: "test" }, session: { id: "active" } });
  client.setQueryData(
    ["me", "tenants"],
    [{ tenantId: "t", companyId: "mte", companyType: "owner", isAdmin: false }],
  );
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (request: Request) => {
    expect(new URL(request.url).pathname).toBe("/projects/p/pilots");
    return reply();
  });
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: "/m/$tenantId/projekte/$projectId/pilot",
    component: PilotPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ["/m/t/projekte/p/pilot"] }),
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return async () => {
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["tenant", "t", "structure", "pilots"] });
    });
  };
}

test("FA-826 · T-35 · Beim Entzug des Projektzugriffs verschwinden auch die geschützten Verweise aus dem geöffneten Protokoll", async () => {
  const first = {
    project: "Kontrollstand",
    editable: true,
    targets: [target],
    comparisons: [],
    entries: [
      {
        code: "PROBE",
        author: "Test",
        action: start,
        version: 1,
        createdAt: "2026-12-21T09:00:00Z",
      },
    ],
  };
  let allowed = true;

  const refresh = openPilot(() =>
    allowed
      ? Response.json(first)
      : Response.json({ message: "Projektzugriff entzogen.", code: "FORBIDDEN" }, { status: 403 }),
  );
  expect(await screen.findByText(/Probe\/Meldewege/)).toBeDefined();
  allowed = false;
  await refresh();
  expect(await screen.findByText("Projektzugriff entzogen.")).toBeDefined();
  expect(screen.queryByText(/Probe\/Meldewege/)).toBeNull();
  expect(screen.queryByText(/PROBE/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Konflikt melden" })).toBeNull();
});

test("FA-708 · T-36 · Ein negativer Nachtest von AAA entwertet den geöffneten Entscheid auch bei unveränderter Journalversion", async () => {
  const entries = log(authorizedPilot, ...CHECKS.map((key) => proof(key))).map((e) => ({
    ...e,
    code: "PILOT",
    createdAt: "2026-12-21T10:00:00Z",
    author: "Test",
  }));
  const comparisons = [comparison];
  const refresh = openPilot(() =>
    Response.json({ project: "Abnahme", editable: true, entries, targets: [target], comparisons }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Gesamtbewertung erfassen" }));
  const checkbox = screen.getByLabelText<HTMLInputElement>(/Gesamtbewertung positiv/);
  expect(checkbox.disabled).toBe(false);
  fireEvent.click(checkbox);
  fireEvent.change(screen.getByLabelText(/Entscheidverweis/), {
    target: { value: "Akte/Beurteilung" },
  });
  comparisons.push({ ...comparison, id: "Nachtest", version: comparison.version + 1, ok: false });
  await refresh();
  expect(await screen.findByText(/Der Stand hat sich geändert/)).toBeDefined();
  expect(checkbox.checked).toBe(true);
  expect(screen.getByDisplayValue("Akte/Beurteilung")).toBeDefined();
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Gesamtbewertung festhalten" }).disabled,
  ).toBe(true);
  expect(screen.getByText("Vergleich nicht mehr aktuell")).toBeDefined();
});
