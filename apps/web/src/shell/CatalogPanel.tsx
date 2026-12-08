import { isOneOf, objectAddress, searchTemplates } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useDeferredValue, useMemo, useState } from "react";
import type { TemplateDto } from "../api/catalog-queries.ts";
import { currentCatalogQuery } from "../api/catalog-queries.ts";
import type { TemplateObject } from "../design-system/index.ts";
import {
  BACNET_TYPES,
  Chip,
  EmptyState,
  PanelHeader,
  SearchInput,
  TemplateCard,
} from "../design-system/index.ts";
import { LoadError } from "../feedback/LoadError.tsx";

/** Mehr Karten auf einmal machen die Schublade träge; die Suche grenzt ein. */
const CARD_LIMIT = 40;

export function cardObjects(template: TemplateDto): ReadonlyArray<TemplateObject> {
  return template.objects.flatMap((object) =>
    isOneOf(BACNET_TYPES, object.type)
      ? [
          {
            type: object.type,
            address: objectAddress(object.type, object.address),
            text: object.unit === undefined ? object.textFix : `${object.textFix} [${object.unit}]`,
            optional: object.optional,
          },
        ]
      : [],
  );
}

/**
 * Vorlagen-Bibliothek «AT Funktionen» (FA-555): Suche nach Muster, Bezeichnung oder Kategorie, Filter nach
 * Kategorie (= Apparat aus B4). Zeigt die neueste veröffentlichte Katalogversion.
 */
export function CatalogPanel({ tenantId }: { readonly tenantId: string }) {
  const catalog = useQuery(currentCatalogQuery(tenantId));
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>();
  const deferredQuery = useDeferredValue(query);
  const templates = catalog.data?.templates;

  const categories = useMemo(
    () =>
      [...new Set((templates ?? []).map((template) => template.category))].toSorted((a, b) =>
        a.localeCompare(b, "de-CH"),
      ),
    [templates],
  );
  const hits = useMemo(
    () => searchTemplates(templates ?? [], deferredQuery, category),
    [templates, deferredQuery, category],
  );

  if (catalog.isError) {
    return (
      <>
        <PanelHeader label="AT Funktionen" />
        <LoadError error={catalog.error} onRetry={() => void catalog.refetch()} />
      </>
    );
  }
  if (catalog.data === null) {
    return (
      <>
        <PanelHeader label="AT Funktionen" />
        <EmptyState
          title="Keine Vorlagen"
          text="Der Katalog erscheint, sobald eine Katalogversion veröffentlicht ist."
          action={
            <Link to="/m/$tenantId/katalog" params={{ tenantId }} className="il-btn">
              Katalogverwaltung
            </Link>
          }
        />
      </>
    );
  }
  return (
    <>
      <PanelHeader
        title="AT Funktionen"
        subtitle={
          catalog.data === undefined
            ? undefined
            : `${catalog.data.version.label} · ${catalog.data.templates.length} Vorlagen`
        }
      />
      <div className="app-panel-search">
        <SearchInput
          placeholder="Vorlage suchen, z. B. Pumpe"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {categories.length === 0 ? null : (
        <div className="app-chip-row" role="group" aria-label="Kategorie">
          <Chip active={category === undefined} onClick={() => setCategory(undefined)}>
            Alle
          </Chip>
          {categories.map((name) => (
            <Chip
              key={name}
              active={category === name}
              onClick={() => setCategory(category === name ? undefined : name)}
            >
              {name}
            </Chip>
          ))}
        </div>
      )}
      {catalog.isPending ? <progress aria-label="Katalog wird geladen" /> : null}
      <p className="app-panel-count" role="status">
        {catalog.isPending
          ? ""
          : `${hits.length} ${hits.length === 1 ? "Vorlage" : "Vorlagen"}${hits.length > CARD_LIMIT ? `, erste ${CARD_LIMIT} angezeigt` : ""}`}
      </p>
      <div className="app-template-list">
        {hits.slice(0, CARD_LIMIT).map((template) => (
          <TemplateCard
            key={template.pattern}
            category={template.category}
            pattern={template.pattern}
            title={template.title}
            objects={cardObjects(template)}
          />
        ))}
      </div>
    </>
  );
}
