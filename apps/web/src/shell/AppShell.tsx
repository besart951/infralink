import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, getRouteApi, useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import { sessionQuery, tenantsQuery } from "../api/queries.ts";
import { authClient } from "../auth/auth-client.ts";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  PanelHeader,
  SearchInput,
} from "../design-system/index.ts";
import { ColorSchemeSetting } from "../theme/ColorSchemeSetting.tsx";

const tenantRoute = getRouteApi("/m/$tenantId");

/**
 * App-Rahmen wie im Prototyp (#34): Header 48 px, Explorer 288 px, Hauptspalte, Katalog 360 px. Unter 1280 px wird
 * der Katalog, unter 1000 px auch der Explorer zur Schublade.
 */
export function AppShell() {
  const { tenantId } = tenantRoute.useParams();
  const session = useQuery(sessionQuery);
  const tenants = useQuery(tenantsQuery);
  const current = tenants.data?.find((tenant) => tenant.tenantId === tenantId);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const userMenuId = useId();
  const tenantMenuId = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function signOut() {
    await authClient.signOut();
    queryClient.clear();
    await navigate({ to: "/anmelden" });
  }

  return (
    <div className="app-shell" data-explorer-open={explorerOpen} data-catalog-open={catalogOpen}>
      <header className="app-header">
        <IconButton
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
          InfraLink
        </Link>
        <button type="button" className="il-btn il-btn-ghost" popoverTarget={tenantMenuId}>
          {current?.tenantName ?? "Mandant"}
          <Icon name="chevron" className="app-menu-chev" />
        </button>
        <div id={tenantMenuId} popover="auto" className="app-menu app-menu-start">
          <p className="il-panel-label">Mandant wechseln</p>
          <ul className="app-menu-list">
            {(tenants.data ?? []).map((tenant) => (
              <li key={tenant.tenantId}>
                <Link
                  to="/m/$tenantId"
                  params={{ tenantId: tenant.tenantId }}
                  aria-current={tenant.tenantId === tenantId ? "page" : undefined}
                >
                  {tenant.tenantName}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <nav className="app-header-nav" aria-label="Bereiche">
          <Link to="/m/$tenantId/verwaltung" params={{ tenantId }} className="il-btn il-btn-ghost">
            Firmen und Benutzer
          </Link>
        </nav>
        <div className="app-header-end">
          <Button
            className="app-drawer-toggle app-drawer-toggle-catalog"
            variant="accent"
            icon="catalog"
            aria-expanded={catalogOpen}
            aria-controls="app-catalog"
            onClick={() => setCatalogOpen(!catalogOpen)}
          >
            AT Funktionen
          </Button>
          <button type="button" className="il-btn il-btn-ghost" popoverTarget={userMenuId}>
            {session.data?.user.name ?? "Konto"}
            <Icon name="chevron" className="app-menu-chev" />
          </button>
          <div id={userMenuId} popover="auto" className="app-menu app-menu-end">
            <p className="app-menu-account">{session.data?.user.email}</p>
            <ColorSchemeSetting />
            <Button variant="ghost" onClick={() => void signOut()}>
              Abmelden
            </Button>
          </div>
        </div>
      </header>
      <nav id="app-explorer" className="app-explorer" aria-label="Anlagen-Explorer">
        <PanelHeader label="Anlagen-Explorer" />
        <div className="app-panel-search">
          <SearchInput placeholder="Gruppe, Schrank, Anlage …" label="Explorer durchsuchen" />
        </div>
        <EmptyState
          title="Keine Gebäudegruppen"
          text="Die Struktur erscheint nach dem Import der Anlagedatenbank."
        />
      </nav>
      <main className="app-main">
        <Outlet />
      </main>
      <aside id="app-catalog" className="app-catalog" aria-label="AT Funktionen">
        <PanelHeader label="AT Funktionen" />
        <EmptyState
          title="Keine Vorlagen"
          text="Der Katalog erscheint, sobald eine Katalogversion veröffentlicht ist."
        />
      </aside>
    </div>
  );
}
