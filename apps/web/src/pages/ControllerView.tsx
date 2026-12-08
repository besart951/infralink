import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { BACNET_TYPES, Breadcrumb, Chip, EmptyState, SearchInput } from "../design-system/index.ts";

const controllerRoute = getRouteApi("/m/$tenantId/anlagen/$group/$cabinet/$controller");

/**
 * Hauptspalte eines Controllers. Pfad Gruppe → Schaltschrank → Controller und Filter stehen typisiert in der URL
 * und überleben ein Neuladen (#32). Die Feldgeräte folgen mit den Strukturdaten (M5).
 */
export function ControllerView() {
  const { group, cabinet, controller } = controllerRoute.useParams();
  const search = controllerRoute.useSearch();
  const navigate = useNavigate({ from: "/m/$tenantId/anlagen/$group/$cabinet/$controller" });

  return (
    <section className="app-view" aria-labelledby="controller-title">
      <h1 id="controller-title" className="il-visually-hidden">
        Controller {controller}
      </h1>
      <Breadcrumb
        items={[
          { label: group, kind: "code" },
          { label: cabinet, kind: "code" },
          { label: controller, kind: "sps" },
        ]}
      />
      <div className="app-filterbar" role="search">
        <SearchInput
          label="Feldgeräte und Objekte filtern"
          placeholder="Filtern …"
          value={search.q ?? ""}
          onChange={(event) =>
            void navigate({
              search: (previous) => ({
                ...previous,
                q: event.target.value === "" ? undefined : event.target.value,
              }),
              replace: true,
            })
          }
        />
        <div className="app-chips" role="group" aria-label="Objekttyp">
          {BACNET_TYPES.map((type) => (
            <Chip
              key={type}
              active={search.typ === type}
              onClick={() =>
                void navigate({
                  search: (previous) => ({
                    ...previous,
                    typ: previous.typ === type ? undefined : type,
                  }),
                  replace: true,
                })
              }
            >
              {type}
            </Chip>
          ))}
        </div>
      </div>
      <EmptyState
        title="Keine Feldgeräte"
        text="Feldgeräte erscheinen hier, sobald der Controller Daten hat."
      />
    </section>
  );
}
