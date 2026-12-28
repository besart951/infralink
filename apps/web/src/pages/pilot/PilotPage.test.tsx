import { afterEach, expect, test, vi } from "vite-plus/test";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  createMemoryHistory,
  RouterProvider,
} from "@tanstack/react-router";
import { start, target } from "@infralink/domain/testing/pilot";
import { PilotPage } from "./PilotPage.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("FA-826 · T-35 · Beim Entzug des Projektzugriffs verschwinden auch die geschützten Verweise aus dem geöffneten Protokoll", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(["session"], { user: { id: "test" }, session: { id: "active" } });
  client.setQueryData(
    ["me", "tenants"],
    [{ tenantId: "t", companyId: "mte", companyType: "owner", isAdmin: false }],
  );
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
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (request: Request) => {
    expect(new URL(request.url).pathname).toBe("/projects/p/pilots");
    return allowed
      ? Response.json(first)
      : Response.json({ message: "Projektzugriff entzogen.", code: "FORBIDDEN" }, { status: 403 });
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
  expect(await screen.findByText(/Probe\/Meldewege/)).toBeDefined();
  allowed = false;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["tenant", "t", "structure", "pilots"] });
  });
  expect(await screen.findByText("Projektzugriff entzogen.")).toBeDefined();
  expect(screen.queryByText(/Probe\/Meldewege/)).toBeNull();
  expect(screen.queryByText(/PROBE/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Konflikt melden" })).toBeNull();
});
