import { api } from "./api/client.ts";
import { inspectionSearch } from "./pages/inspections/inspection-search.ts";
import { parseControllerSearch } from "./pages/controller/controller-search.ts";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { sessionQuery, tenantsQuery } from "./api/queries.ts";
import { EmptyState } from "./design-system/index.ts";
import { Toaster } from "./feedback/toaster.tsx";
import { SignInPage } from "./pages/SignInPage.tsx";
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
      const { response } = await api.POST("/dev/auth/sign-in", {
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
  component: lazyRouteComponent(
    () => import("./pages/AdministrationPage.tsx"),
    "AdministrationPage",
  ),
});

const structureRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/struktur",
  component: lazyRouteComponent(() => import("./pages/StructurePage.tsx"), "StructurePage"),
});

const projectsRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte",
  component: lazyRouteComponent(() => import("./pages/ProjectsPage.tsx"), "ProjectsPage"),
});

type PlanSearch = { filter?: "all" | "conflicts"; offset?: number };
const costRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte/$projectId/kalkulation",
  component: lazyRouteComponent(() => import("./pages/costing/CostPage.tsx"), "CostPage"),
});
const pilotRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte/$projectId/pilot",
  component: lazyRouteComponent(() => import("./pages/pilot/PilotPage.tsx"), "PilotPage"),
});
const materialRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte/$projectId/material",
  component: lazyRouteComponent(() => import("./pages/materials/MaterialPage.tsx"), "MaterialPage"),
});
const schematicsRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte/$projectId/plaene",
  validateSearch: (search): PlanSearch => {
    const valid: PlanSearch = {};
    if (search.filter === "all" || search.filter === "conflicts") {
      valid.filter = search.filter;
    }
    if (
      typeof search.offset === "number" &&
      Number.isSafeInteger(search.offset) &&
      search.offset > 0
    ) {
      valid.offset = search.offset;
    }
    return valid;
  },
  component: lazyRouteComponent(
    () => import("./pages/schematics/SchematicsPage.tsx"),
    "SchematicsPage",
  ),
});
const schematicRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte/$projectId/plaene/$planId",
  validateSearch: (search): { position?: string } =>
    typeof search.position === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(search.position)
      ? { position: search.position }
      : {},
  component: lazyRouteComponent(
    () => import("./pages/schematics/PlanEditorPage.tsx"),
    "PlanEditorPage",
  ),
});

const comparisonRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte/$projectId/plaene/$planId/vergleich/$fromId",
  component: lazyRouteComponent(
    () => import("./pages/schematics/PlanComparisonPage.tsx"),
    "PlanComparisonPage",
  ),
});
const catalogRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/katalog",
  component: lazyRouteComponent(() => import("./pages/CatalogPage.tsx"), "CatalogPage"),
});

const cabinetRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/schraenke/$cabinetId",
  component: lazyRouteComponent(() => import("./pages/CabinetPage.tsx"), "CabinetPage"),
});

const engineeringRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/anlagen/$group/$cabinet/$controller/planung/$section",
  validateSearch: inspectionSearch,
  component: lazyRouteComponent(
    () => import("./pages/engineering/EngineeringPage.tsx"),
    "EngineeringPage",
  ),
});
const controllerRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/anlagen/$group/$cabinet/$controller",
  validateSearch: parseControllerSearch,
  component: lazyRouteComponent(() => import("./pages/ControllerView.tsx"), "ControllerView"),
});

export const routeTree = rootRoute.addChildren([
  signInRoute,
  indexRoute,
  tenantRoute.addChildren([
    tenantHomeRoute,
    administrationRoute,
    structureRoute,
    projectsRoute,
    pilotRoute,
    materialRoute,
    costRoute,
    schematicsRoute,
    schematicRoute,
    comparisonRoute,
    catalogRoute,
    cabinetRoute,
    controllerRoute,
    engineeringRoute,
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
