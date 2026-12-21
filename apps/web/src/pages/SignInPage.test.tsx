import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { sessionQuery } from "../api/queries.ts";
import { routeTree } from "../router.tsx";
import { expectAccessible } from "../test/accessibility.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function openWithoutSession(path: string) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(sessionQuery.queryKey, null);
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const requests: Array<Request> = [];
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    return Promise.resolve(Response.json({ message: "Nicht verfügbar" }, { status: 404 }));
  });
  await router.load();
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("textbox", { name: /E-Mail/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Microsoft/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Anmeldelink senden" })).toBeTruthy();
  await expectAccessible(container);
  return requests;
}

describe("Anmeldeseite (FA-103, WCAG 2.1 AA)", () => {
  test("Nach fehlgeschlagener lokaler Anmeldung zeigt das Formular beide Anmeldewege", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_DEV_AUTO_LOGIN", "1");
    const requests = await openWithoutSession("/");
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      url: expect.stringMatching(/\/dev\/auth\/sign-in$/),
      method: "POST",
      credentials: "include",
      redirect: "error",
    });
  });

  test.each([
    { reason: "ohne Schalter", dev: true, flag: undefined },
    { reason: "mit ausgeschaltetem Schalter", dev: true, flag: "0" },
    { reason: "im Produktivmodus trotz Schalter", dev: false, flag: "1" },
  ])("Keine automatische Anmeldung $reason", async ({ dev, flag }) => {
    vi.stubEnv("DEV", dev);
    vi.stubEnv("VITE_DEV_AUTO_LOGIN", flag);
    expect(await openWithoutSession("/")).toHaveLength(0);
  });

  test("FA-554: Nach Sitzungswechsel bleibt der Hinweis ohne erneute automatische Anmeldung sichtbar", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_DEV_AUTO_LOGIN", "1");
    expect(await openWithoutSession("/anmelden?ended=true")).toHaveLength(0);
    expect(screen.getByRole("alert").textContent).toContain("Die Sitzung ist beendet");
  });
});
