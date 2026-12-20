import { API_URL } from "./config.ts";
import { parseControllerSearch } from "./pages/controller/controller-search.ts";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { sessionQuery, tenantsQuery } from "./api/queries.ts";
import { EmptyState } from "./design-system/index.ts";
import { Toaster } from "./feedback/toaster.tsx";
import { AdministrationPage } from "./pages/AdministrationPage.tsx";
import { CabinetPage } from "./pages/CabinetPage.tsx";
import { CatalogPage } from "./pages/CatalogPage.tsx";
import { ControllerView } from "./pages/ControllerView.tsx";
import { ProjectsPage } from "./pages/ProjectsPage.tsx";
import { SignInPage } from "./pages/SignInPage.tsx";
import { StructurePage } from "./pages/StructurePage.tsx";
import { TenantChooser } from "./pages/TenantChooser.tsx";
import { AppShell } from "./shell/AppShell.tsx";

type RouterContext = { readonly queryClient: QueryClient };

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/anmelden",
  validateSearch: (search): { ended?: boolean } => (search.ended === true ? { ended: true } : {}),
  component: () => (
    <>
      <title>Anmelden · InfraLink</title>
      <SignInPage sessionEnded={signInRoute.useSearch().ended === true} />
    </>
  ),
});

async function requireSession(queryClient: QueryClient): Promise<void> {
  // Veraltete Sitzung neu prüfen, damit eine anderswo beendete Sitzung nicht 60 s lang als gültig gilt.
  const session = await queryClient.ensureQueryData({ ...sessionQuery, revalidateIfStale: true });
  if (
    session === null &&
    import.meta.env.DEV &&
    import.meta.env.VITE_DEV_AUTO_LOGIN === "1" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
  ) {
    // Nur beim Einstieg in einen geschützten Bereich. /anmelden bleibt nach der Abmeldung erreichbar.
    try {
      const response = await fetch(API_URL + "/dev/auth/sign-in", {
        method: "POST",
        credentials: "include",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok && (await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 }))) {
        return;
      }
    } catch {
      // Eine fehlende lokale API darf die reguläre Anmeldung nicht verhindern.
    }
  }
  if (session === null) {
    // TanStack Router leitet über ein geworfenes redirect() um; das ist kein Fehlerobjekt.
    // oxlint-disable-next-line typescript/only-throw-error
    throw redirect({ to: "/anmelden" });
  }
}

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: ({ context }) => requireSession(context.queryClient),
  component: () => (
    <>
      <title>Mandant wählen · InfraLink</title>
      <TenantChooser />
    </>
  ),
});

/** Alles unter `/m/$tenantId` läuft im gewählten Mandanten; Mitgliedschaft prüft der Server bei jeder Anfrage. */
const tenantRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/m/$tenantId",
  beforeLoad: async ({ context, params }) => {
    await requireSession(context.queryClient);
    const tenants = await context.queryClient.ensureQueryData(tenantsQuery);
    if (!tenants.some((tenant) => tenant.tenantId === params.tenantId)) {
      // oxlint-disable-next-line typescript/only-throw-error
      throw redirect({ to: "/" });
    }
  },
  // Auch dauerhafte Fehlermeldungen gehören nur zum aktuellen Mandanten und zur Sitzung.
  component: () => (
    <Toaster key={tenantRoute.useParams().tenantId}>
      <AppShell />
    </Toaster>
  ),
});

const tenantHomeRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/",
  component: () => (
    <>
      <title>Anlagen · InfraLink</title>
      <EmptyState
        title="Nichts ausgewählt"
        text="Wählen Sie links einen Schaltschrank oder Controller."
      />
    </>
  ),
});

const administrationRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/verwaltung",
  component: () => (
    <>
      <title>Firmen und Benutzer · InfraLink</title>
      <AdministrationPage />
    </>
  ),
});

const structureRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/struktur",
  component: () => (
    <>
      <title>Struktur · InfraLink</title>
      <StructurePage />
    </>
  ),
});

const projectsRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte",
  component: () => (
    <>
      <title>Projekte · InfraLink</title>
      <ProjectsPage />
    </>
  ),
});

const catalogRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/katalog",
  component: () => (
    <>
      <title>Kataloge · InfraLink</title>
      <CatalogPage />
    </>
  ),
});

const cabinetRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/schraenke/$cabinetId",
  component: CabinetPage,
});

const controllerRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/anlagen/$group/$cabinet/$controller",
  validateSearch: parseControllerSearch,
  component: ControllerView,
});

export const routeTree = rootRoute.addChildren([
  signInRoute,
  indexRoute,
  tenantRoute.addChildren([
    tenantHomeRoute,
    administrationRoute,
    structureRoute,
    projectsRoute,
    catalogRoute,
    cabinetRoute,
    controllerRoute,
  ]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient }, defaultPreload: "intent" });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
