import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useId, useRef, useState } from "react";
import { sessionQuery, tenantsQuery } from "../api/queries.ts";
import { authClient } from "../auth/auth-client.ts";
import { Flag, Icon, IconButton } from "../design-system/index.ts";
import { ColorSchemeSetting } from "../theme/ColorSchemeSetting.tsx";
import { AccountCodeSetting } from "./AccountCodeSetting.tsx";
import { CatalogPanel } from "./CatalogPanel.tsx";
import { Drawer } from "./Drawer.tsx";
import { Explorer } from "./Explorer.tsx";
import { RealtimeProvider, useLiveStatus } from "../realtime/RealtimeProvider.tsx";

const tenantRoute = getRouteApi("/m/$tenantId");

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
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const explorerTrigger = useRef<HTMLButtonElement>(null);
  const catalogTrigger = useRef<HTMLButtonElement>(null);
  const tenantMenu = useRef<HTMLDivElement>(null);
  const userMenu = useRef<HTMLDivElement>(null);
  const userMenuId = useId();
  const tenantMenuId = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();
  const closeExplorer = useCallback(() => setExplorerOpen(false), []);
  const closeCatalog = useCallback(() => setCatalogOpen(false), []);

  /** Erst wegnavigieren (die Rückfrage bei ungespeicherten Änderungen kann das abbrechen), dann abmelden. */
  async function signOut() {
    hide(userMenu.current);
    await navigate({ to: "/anmelden" });
    if (router.state.location.pathname !== "/anmelden") {
      return;
    }
    await authClient.signOut();
    queryClient.clear();
    queryClient.setQueryData(sessionQuery.queryKey, null);
  }

  return (
    <RealtimeProvider key={tenantId} tenantId={tenantId}>
      <div className="app-shell" data-explorer-open={explorerOpen} data-catalog-open={catalogOpen}>
        <header className="app-header">
          <IconButton
            ref={explorerTrigger}
            className="app-drawer-toggle app-drawer-toggle-explorer"
            icon="menu"
            label="Anlagen-Explorer"
            aria-expanded={explorerOpen}
            aria-controls="app-explorer"
            onClick={() => setExplorerOpen(!explorerOpen)}
          />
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
            <button
              ref={catalogTrigger}
              type="button"
              className="il-btn il-btn-accent app-drawer-toggle app-drawer-toggle-catalog"
              aria-expanded={catalogOpen}
              aria-controls="app-catalog"
              onClick={() => setCatalogOpen(!catalogOpen)}
            >
              <Icon name="catalog" />
              <span className="app-header-text">AT Funktionen</span>
            </button>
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
        <Drawer
          id="app-explorer"
          className="app-explorer"
          label="Anlagen-Explorer"
          element="nav"
          open={explorerOpen}
          onClose={closeExplorer}
          trigger={explorerTrigger}
        >
          <Explorer tenantId={tenantId} onNavigate={closeExplorer} />
        </Drawer>
        <main className="app-main">
          <Outlet key={tenantId} />
        </main>
        <Drawer
          id="app-catalog"
          className="app-catalog"
          label="AT Funktionen"
          element="aside"
          open={catalogOpen}
          onClose={closeCatalog}
          trigger={catalogTrigger}
        >
          <CatalogPanel tenantId={tenantId} />
        </Drawer>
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
