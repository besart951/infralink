import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "@tanstack/react-router";
import { tenantsQuery } from "../api/queries.ts";
import { EmptyState } from "../design-system/index.ts";
import { LoadError } from "../feedback/LoadError.tsx";

/** Nach der Anmeldung: ein Mandant öffnet sich direkt, bei mehreren wählt die Person (ADR 0003). */
export function TenantChooser() {
  const tenants = useQuery(tenantsQuery);
  if (tenants.isPending) {
    return <main className="app-signin" aria-busy="true" />;
  }
  if (tenants.isError) {
    return (
      <main className="app-signin">
        <div className="app-signin-panel">
          <LoadError error={tenants.error} onRetry={() => void tenants.refetch()} />
        </div>
      </main>
    );
  }
  const list = tenants.data ?? [];
  const only = list.length === 1 ? list[0] : undefined;
  if (only !== undefined) {
    return <Navigate to="/m/$tenantId" params={{ tenantId: only.tenantId }} replace />;
  }
  return (
    <main className="app-signin">
      <div className="app-signin-panel">
        <h1 className="app-signin-title">Mandant wählen</h1>
        {list.length === 0 ? (
          <EmptyState
            title="Kein Mandant"
            text="Ihr Konto ist noch keinem Mandanten zugeordnet. Bitte wenden Sie sich an die Person, die Sie eingeladen hat."
          />
        ) : (
          <ul className="app-menu-list">
            {list.map((tenant) => (
              <li key={tenant.tenantId}>
                <Link to="/m/$tenantId" params={{ tenantId: tenant.tenantId }}>
                  {tenant.tenantName}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
