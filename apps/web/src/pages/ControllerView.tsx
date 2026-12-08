import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BACNET_TYPES, Breadcrumb, Chip, EmptyState, SearchInput } from "../design-system/index.ts";

const controllerRoute = getRouteApi("/m/$tenantId/anlagen/$group/$cabinet/$controller");
const URL_DELAY_MS = 250;

/**
 * Hauptspalte eines Controllers. Pfad Gruppe → Schaltschrank → Controller und Filter stehen typisiert in der URL
 * und überleben ein Neuladen (#32). Das Suchfeld hält seinen Wert lokal und schreibt ihn verzögert in die URL,
 * damit der Cursor beim Tippen nicht springt. Die Feldgeräte folgen mit den Strukturdaten (M5).
 */
export function ControllerView() {
  const { group, cabinet, controller } = controllerRoute.useParams();
  const search = controllerRoute.useSearch();
  const navigate = useNavigate({ from: "/m/$tenantId/anlagen/$group/$cabinet/$controller" });
  const [text, setText] = useState(search.q ?? "");
  const [seenQuery, setSeenQuery] = useState(search.q);

  // Neue URL von aussen (Zurück, Link): Suchfeld während des Renderns nachführen (React «adjusting state»).
  if (search.q !== seenQuery) {
    setSeenQuery(search.q);
    if ((search.q ?? "") !== text) {
      setText(search.q ?? "");
    }
  }

  useEffect(() => {
    if (text === (search.q ?? "")) {
      return;
    }
    const timer = setTimeout(() => {
      void navigate({
        search: (previous) => ({ ...previous, q: text === "" ? undefined : text }),
        replace: true,
      });
    }, URL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, search.q, navigate]);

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
          value={text}
          onChange={(event) => setText(event.target.value)}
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
