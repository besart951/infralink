import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { describe, expect, test } from "vite-plus/test";
import { sessionQuery, tenantsQuery } from "./api/queries.ts";
import { parseControllerSearch } from "./pages/controller/controller-search.ts";
import { routeTree } from "./router.tsx";

const TENANT = "11111111-2222-4333-8444-555555555555";

function signedIn(): QueryClient {
  const queryClient = new QueryClient();
  queryClient.setQueryData(sessionQuery.queryKey, {
    user: {
      id: "u1",
      name: "Planer",
      email: "planer@example.ch",
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    session: {
      id: "s1",
      userId: "u1",
      token: "t",
      expiresAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
  queryClient.setQueryData(tenantsQuery.queryKey, [
    {
      tenantId: TENANT,
      tenantName: "FZAG",
      companyId: TENANT,
      companyType: "planner",
      isAdmin: false,
    },
  ]);
  return queryClient;
}

describe("Routing mit typisierten Pfaden und Filtern (#32)", () => {
  test("Filter aus der URL werden geprüft: unbekannte Typen fallen weg", () => {
    expect(parseControllerSearch({ q: "Vtl", typ: "AI" })).toEqual({ q: "Vtl", typ: "AI" });
    expect(parseControllerSearch({ q: "", typ: "XX" })).toEqual({});
  });

  test("FA-552: Nur gültige Anlagen, Zuständigkeiten und aktive Schalter übernehmen", () => {
    const combined = {
      q: "Vtl",
      typ: "AI",
      responsibility: "U",
      plantId: TENANT,
      errors: true,
      deviation: true,
    };
    expect(parseControllerSearch(combined)).toEqual(combined);
    expect(
      parseControllerSearch({
        plantId: "fremd",
        responsibility: "X",
        errors: false,
        deviation: "nein",
      }),
    ).toEqual({});
  });
  test("Filterzustand steht in der URL und überlebt ein Neuladen", async () => {
    const url = `/m/${TENANT}/anlagen/228/1111-00/AAA?q=Vtl14&typ=AO`;
    const first = createRouter({
      routeTree,
      context: { queryClient: signedIn() },
      history: createMemoryHistory({ initialEntries: [url] }),
    });
    await first.load();
    expect(first.state.location.search).toEqual({ q: "Vtl14", typ: "AO" });
    await first.navigate({ to: ".", search: (previous) => ({ ...previous, typ: "BI" }) });
    const href = first.state.location.href;

    // «Neuladen»: neuer Router, gleiche Adresse
    const reloaded = createRouter({
      routeTree,
      context: { queryClient: signedIn() },
      history: createMemoryHistory({ initialEntries: [href] }),
    });
    await reloaded.load();
    expect(reloaded.state.location.search).toEqual({ q: "Vtl14", typ: "BI" });
    expect(reloaded.state.matches.at(-1)?.params).toMatchObject({
      group: "228",
      cabinet: "1111-00",
      controller: "AAA",
    });
  });

  test("ohne Anmeldung geht es zur Anmeldeseite", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sessionQuery.queryKey, null);
    const router = createRouter({
      routeTree,
      context: { queryClient },
      history: createMemoryHistory({ initialEntries: [`/m/${TENANT}`] }),
    });
    await router.load();
    expect(router.state.location.pathname).toBe("/anmelden");
  });
});
