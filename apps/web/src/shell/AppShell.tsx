import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  getRouteApi,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { useId, useRef } from "react";
import { sessionQuery, tenantsQuery } from "../api/queries.ts";
import { authClient } from "../auth/auth-client.ts";
import { Button, Flag, Icon, IconButton } from "../design-system/index.ts";
import { ColorSchemeSetting } from "../theme/ColorSchemeSetting.tsx";
import { AccountCodeSetting } from "./AccountCodeSetting.tsx";
import { CatalogPanel } from "./CatalogPanel.tsx";
import { Drawer, usePanel } from "./Drawer.tsx";
import { Explorer } from "./Explorer.tsx";
import { RealtimeProvider, useLiveStatus } from "../realtime/RealtimeProvider.tsx";

const tenantRoute = getRouteApi("/m/$tenantId");

/** Bei vergrössertem Text kann die Kopfzeile umbrechen. */
function measureHeader(header: HTMLElement | null) {
  if (!header) {
    return;
  }
  const observer = new ResizeObserver(() => {
    header.parentElement?.style.setProperty("--header-height", `${header.offsetHeight}px`);
  });
  observer.observe(header);
  return () => observer.disconnect();
}
function hide(menu: HTMLElement | null) {
  if (menu !== null && typeof menu.hidePopover === "function" && menu.matches(":popover-open")) {
    menu.hidePopover();
  }
}

/**
 * App-Rahmen wie im Prototyp (#34): Header 48 px, Explorer 288 px, Hauptspalte, Katalog 360 px. Unter 1280 px wird
 * der Katalog, unter 1000 px auch der Explorer zur Schublade. Die Hauptspalte wird pro Mandant neu aufgebaut, damit
 * kein Entwurf in einen anderen Mandanten mitgeht.
 */
export function AppShell() {
  const { tenantId } = tenantRoute.useParams();
  const session = useQuery(sessionQuery);
  const tenants = useQuery(tenantsQuery);
  const current = tenants.data?.find((tenant) => tenant.tenantId === tenantId);
  const explorer = usePanel("(width < 1000px)");
  const catalog = usePanel("(width < 1280px)");
  const tenantMenu = useRef<HTMLDivElement>(null);
  const userMenu = useRef<HTMLDivElement>(null);
  const userMenuId = useId();
  const tenantMenuId = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const signOutAttempt = useRef(0);
  const wideWorkspace = useRouterState({
    select: (state) =>
      state.matches.some(
        (match) =>
          match.routeId.startsWith("/m/$tenantId/projekte/$projectId/plaene/$planId") ||
          match.routeId.endsWith("/planung/$section"),
      ),
  });
  /** Erst wegnavigieren (die Rückfrage bei ungespeicherten Änderungen kann das abbrechen), dann abmelden. */
  async function signOut() {
    hide(userMenu.current);
    // Ein abgebrochener Wechsel kann erst mit der nächsten Navigation zurückkehren.
    const attempt = ++signOutAttempt.current;
    await navigate({ to: "/anmelden" });
    if (
      attempt !== signOutAttempt.current ||
      router.state.location.pathname !== "/anmelden" ||
      !queryClient.getQueryData(sessionQuery.queryKey)
    ) {
      return;
    }
    await authClient.signOut();
    queryClient.clear();
    queryClient.setQueryData(sessionQuery.queryKey, null);
  }

  return (
    <RealtimeProvider key={tenantId} tenantId={tenantId}>
      <div
        className="app-shell"
        data-explorer-open={!wideWorkspace && explorer.open}
        data-catalog-open={!wideWorkspace && catalog.open}
      >
        <header ref={measureHeader} className="app-header">
          {wideWorkspace ? null : (
            <IconButton
              ref={explorer.trigger}
              icon="menu"
              label={
                explorer.open
                  ? "Ausblenden von Anlagen-Explorer"
                  : "Einblenden von Anlagen-Explorer"
              }
              aria-expanded={explorer.open}
              aria-controls="app-explorer"
              onClick={explorer.toggle}
            />
          )}
          <Link to="/m/$tenantId" params={{ tenantId }} className="app-brand">
            <span className="app-brand-mark" aria-hidden="true">
              <Icon name="sps" />
            </span>
            <span className="app-header-text">InfraLink</span>
          </Link>
          <button
            type="button"
            className="il-btn il-btn-ghost app-header-tenant"
            popoverTarget={tenantMenuId}
          >
            <span className="app-header-ellipsis">{current?.tenantName ?? "Mandant"}</span>
            <Icon name="chevron" className="app-menu-chev" />
          </button>
          <div
            id={tenantMenuId}
            ref={tenantMenu}
            popover="auto"
            className="app-menu app-menu-start"
          >
            <p className="il-panel-label">Mandant wechseln</p>
            <ul className="app-menu-list">
              {(tenants.data ?? []).map((tenant) => (
                <li key={tenant.tenantId}>
                  <Link
                    to="/m/$tenantId"
                    params={{ tenantId: tenant.tenantId }}
                    aria-current={tenant.tenantId === tenantId ? "page" : undefined}
                    onClick={() => hide(tenantMenu.current)}
                  >
                    {tenant.tenantName}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <LiveStatusBadge />
          <nav className="app-header-nav" aria-label="Bereiche">
            <Link to="/m/$tenantId/struktur" params={{ tenantId }} className="il-btn il-btn-ghost">
              Struktur
            </Link>
            <Link to="/m/$tenantId/projekte" params={{ tenantId }} className="il-btn il-btn-ghost">
              Projekte
            </Link>
            <Link to="/m/$tenantId/katalog" params={{ tenantId }} className="il-btn il-btn-ghost">
              Kataloge
            </Link>
            <Link
              to="/m/$tenantId/verwaltung"
              params={{ tenantId }}
              className="il-btn il-btn-ghost"
            >
              Firmen und Benutzer
            </Link>
          </nav>
          <div className="app-header-end">
            {wideWorkspace ? null : (
              <Button
                ref={catalog.trigger}
                variant="accent"
                icon="catalog"
                aria-label={
                  catalog.open ? "Ausblenden von AT Funktionen" : "Einblenden von AT Funktionen"
                }
                aria-expanded={catalog.open}
                aria-controls="app-catalog"
                onClick={catalog.toggle}
              >
                <span className="app-header-text">AT Funktionen</span>
              </Button>
            )}
            <button
              type="button"
              className="il-btn il-btn-ghost"
              popoverTarget={userMenuId}
              aria-label={`Konto ${session.data?.user.name ?? ""}`.trim()}
            >
              <span className="app-header-text app-header-ellipsis">
                {session.data?.user.name ?? "Konto"}
              </span>
              <Icon name="chevron" className="app-menu-chev" />
            </button>
            <div id={userMenuId} ref={userMenu} popover="auto" className="app-menu app-menu-end">
              <p className="app-menu-account">{session.data?.user.email}</p>
              <ul className="app-menu-list">
                <li>
                  <Link
                    to="/m/$tenantId/verwaltung"
                    params={{ tenantId }}
                    onClick={() => hide(userMenu.current)}
                  >
                    Firmen und Benutzer
                  </Link>
                </li>
              </ul>
              <AccountCodeSetting />
              <ColorSchemeSetting />
              <button type="button" className="il-btn il-btn-ghost" onClick={() => void signOut()}>
                Abmelden
              </button>
            </div>
          </div>
        </header>
        {wideWorkspace ? null : (
          <Drawer
            id="app-explorer"
            className="app-explorer"
            label="Anlagen-Explorer"
            element="nav"
            {...explorer.drawer}
          >
            <Explorer tenantId={tenantId} onNavigate={explorer.onNavigate} />
          </Drawer>
        )}
        <main className="app-main">
          <Outlet key={tenantId} />
        </main>
        {wideWorkspace ? null : (
          <Drawer
            id="app-catalog"
            className="app-catalog"
            label="AT Funktionen"
            element="aside"
            {...catalog.drawer}
          >
            <CatalogPanel tenantId={tenantId} />
          </Drawer>
        )}
      </div>
    </RealtimeProvider>
  );
}

/** Zeigt nur einen Unterbruch: dann erscheinen Änderungen anderer erst nach dem Wiederverbinden (FA-707). */
function LiveStatusBadge() {
  const status = useLiveStatus();
  return (
    <span className="app-live-status" role="status">
      {status === "offline" ? <Flag kind="alarm">Live-Verbindung unterbrochen</Flag> : null}
    </span>
  );
}
