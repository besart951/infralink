import { isOneOf, objectAddress, searchTemplates } from "@infralink/domain";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useDeferredValue, useMemo, useState, useLayoutEffect, useRef } from "react";
import type { TemplateDto } from "../api/catalog-queries.ts";
import { currentCatalogQuery } from "../api/catalog-queries.ts";
import type { TemplateObject } from "../design-system/index.ts";
import {
  BACNET_TYPES,
  Button,
  Chip,
  EmptyState,
  PanelHeader,
  SearchInput,
  TemplateCard,
} from "../design-system/index.ts";
import { LoadError } from "../feedback/LoadError.tsx";

/** Mehr Karten auf einmal machen die Schublade träge; die Suche grenzt ein. */
const CARD_LIMIT = 40;
// Bei der üblichen Spaltenbreite passen rund zwei Zeilen neben den Schliessen-Knopf.
const SHORT_LABEL_LENGTH = 60;

function templateCount(count: number) {
  return count.toLocaleString("de-CH") + (count === 1 ? " Vorlage" : " Vorlagen");
}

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
  const search = useRef<HTMLDivElement>(null);
  // Entfernt eine kürzere Live-Version die fokussierte Zusammenfassung, bleibt
  // die Tastatur in der Bibliothek. Ein anderer Fokus wird nie verschoben.
  const trackSummary = useCallback((summary: HTMLElement | null) => {
    if (!summary) {
      return;
    }
    return () => {
      if (document.activeElement === summary) {
        search.current?.querySelector("input")?.focus();
      }
    };
  }, []);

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
  const version = catalog.data?.version;
  const heading = version?.label.replace(/^Beilage B5 /, "");
  const amount = templateCount(templates?.length ?? 0);
  // FA-407 · Jede B4-Freigabe erweitert die Bezeichnung. Die vollständige
  // Versionsangabe bleibt erreichbar, ohne Suche und Vorlagen zu verdrängen.
  const compact = heading !== undefined && heading.length > SHORT_LABEL_LENGTH;
  return (
    <>
      <PanelHeader
        title="AT Funktionen"
        subtitle={heading === undefined || compact ? undefined : heading + " · " + amount}
        actions={
          compact && version ? (
            <details className="app-catalog-version">
              <summary ref={trackSummary}>
                Version {version.number.toLocaleString("de-CH")} · {amount}
              </summary>
              <p>{version.label}</p>
            </details>
          ) : null
        }
      />
      <div ref={search} className="app-panel-search">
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
      <p className={query || category ? "app-panel-count" : "il-visually-hidden"} role="status">
        {catalog.isPending ? "" : templateCount(hits.length)}
      </p>
      <CatalogResults key={JSON.stringify([tenantId, deferredQuery, category])} hits={hits} />
    </>
  );
}

function CatalogResults({ hits }: { readonly hits: ReadonlyArray<TemplateDto> }) {
  const [limit, setLimit] = useState(CARD_LIMIT);
  const list = useRef<HTMLDivElement>(null);
  const shown = Math.min(hits.length, limit);
  useLayoutEffect(() => {
    if (limit > CARD_LIMIT) {
      const cards = list.current?.querySelectorAll<HTMLButtonElement>(".il-tpl-head");
      cards?.[limit - CARD_LIMIT]?.focus();
    }
  }, [limit]);
  return (
    <div className="app-template-list" ref={list}>
      {hits.slice(0, limit).map((template) => (
        <TemplateCard
          key={template.pattern}
          category={template.category}
          pattern={template.pattern}
          title={template.title}
          objects={cardObjects(template)}
        />
      ))}
      {shown < hits.length ? (
        <Button onClick={() => setLimit((value) => value + CARD_LIMIT)}>
          Weitere Vorlagen ({shown} von {hits.length})
        </Button>
      ) : null}
    </div>
  );
}
