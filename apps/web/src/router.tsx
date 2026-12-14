import type { BacnetObjectType, Responsibility } from "@infralink/domain";
import { BACNET_OBJECT_TYPES, isOneOf, RESPONSIBILITIES } from "@infralink/domain";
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
  component: () => (
    <Toaster>
      <Outlet />
    </Toaster>
  ),
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/anmelden",
  component: SignInPage,
});

async function requireSession(queryClient: QueryClient): Promise<void> {
  // Veraltete Sitzung neu prüfen, damit eine anderswo beendete Sitzung nicht 60 s lang als gültig gilt.
  const session = await queryClient.ensureQueryData({ ...sessionQuery, revalidateIfStale: true });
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
  component: TenantChooser,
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
  component: AppShell,
});

const tenantHomeRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/",
  component: () => (
    <EmptyState
      title="Nichts ausgewählt"
      text="Wählen Sie links einen Schaltschrank oder Controller."
    />
  ),
});

const administrationRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/verwaltung",
  component: AdministrationPage,
});

const structureRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/struktur",
  component: StructurePage,
});

const projectsRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/projekte",
  component: ProjectsPage,
});

const catalogRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/katalog",
  component: CatalogPage,
});

const cabinetRoute = createRoute({
  getParentRoute: () => tenantRoute,
  path: "/schraenke/$cabinetId",
  component: CabinetPage,
});

/** Nur bekannte Filter aus geteilten Links übernehmen (FA-552). */
export type ControllerSearch = {
  readonly q?: string;
  readonly typ?: BacnetObjectType;
  readonly plantId?: string;
  readonly responsibility?: Responsibility;
  readonly deviation?: true;
  readonly errors?: true;
};

export function parseControllerSearch(search: {
  readonly q?: unknown;
  readonly typ?: unknown;
  readonly plantId?: unknown;
  readonly responsibility?: unknown;
  readonly deviation?: unknown;
  readonly errors?: unknown;
}): ControllerSearch {
  const { q, typ, plantId, responsibility, deviation, errors } = search;
  const result: { -readonly [K in keyof ControllerSearch]: ControllerSearch[K] } = {};
  if (typeof q === "string" && q !== "") {
    result.q = q;
  }
  if (typeof typ === "string" && isOneOf(BACNET_OBJECT_TYPES, typ)) {
    result.typ = typ;
  }
  if (
    typeof plantId === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(plantId)
  ) {
    result.plantId = plantId;
  }
  if (typeof responsibility === "string" && isOneOf(RESPONSIBILITIES, responsibility)) {
    result.responsibility = responsibility;
  }
  if (deviation === true) {
    result.deviation = true;
  }
  if (errors === true) {
    result.errors = true;
  }
  return result;
}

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
