import type {
  CatalogCombination,
  CatalogTemplate,
  Designation,
  NotificationClassEntry,
  ParsedCatalog,
  StateTextEntry,
} from "./catalog-import.ts";
import type { TemplateChange } from "./deviation.ts";
import { diffTemplates } from "./deviation.ts";
import type { PlantCodeRange } from "./model.ts";
import type { B4EntryOrigin, B4EntryStatus } from "./values.ts";

/**
 * Abgleich einer importierten Mastervorlage mit der aktuellen Katalogversion (Pflichtenheft 6.3): neue, geänderte
 * und entfernte Vorlagen und Kombinationen. Entfernte B4-Einträge werden auslaufend, nicht gelöscht (FA-404).
 */

export type CatalogCombinationEntry = CatalogCombination & {
  readonly status: B4EntryStatus;
  readonly origin: B4EntryOrigin;
};

/** Inhalt einer Katalogversion, wie er gespeichert ist. */
export type CatalogContent = {
  readonly templates: ReadonlyArray<CatalogTemplate>;
  readonly stateTexts: ReadonlyArray<StateTextEntry>;
  readonly notificationClasses: ReadonlyArray<NotificationClassEntry>;
  readonly systemParts: ReadonlyArray<Designation>;
  readonly apparatus: ReadonlyArray<Designation>;
  readonly plantCodeRanges: ReadonlyArray<PlantCodeRange & { readonly name: string }>;
  readonly combinations: ReadonlyArray<CatalogCombinationEntry>;
};

export type TemplateDiff = {
  readonly pattern: string;
  readonly title: string;
  readonly changes: ReadonlyArray<TemplateChange>;
  readonly titleChanged: boolean;
};

export type CatalogDiff = {
  readonly templates: {
    readonly added: ReadonlyArray<string>;
    readonly changed: ReadonlyArray<TemplateDiff>;
    readonly removed: ReadonlyArray<string>;
    readonly unchanged: number;
  };
  readonly combinations: {
    readonly added: ReadonlyArray<CatalogCombination>;
    /** In der Datei nicht mehr vorhanden: werden auslaufend. */
    readonly retiring: ReadonlyArray<CatalogCombination>;
    /** Auslaufend gewesen, jetzt wieder in der Datei: werden wieder aktiv. */
    readonly reactivated: ReadonlyArray<CatalogCombination>;
    /** Aus freigegebenem Antrag, nicht in der Datei: bleiben unverändert (geklärt am 8.12.2026). */
    readonly keptFromRequests: ReadonlyArray<CatalogCombination>;
  };
  readonly stateTexts: CountDiff;
  readonly notificationClasses: CountDiff;
  readonly plantCodeRanges: CountDiff;
};

export type CountDiff = {
  readonly added: number;
  readonly changed: number;
  readonly removed: number;
};

function combinationKey(entry: CatalogCombination): string {
  return `${entry.plantCodeRange.from}-${entry.plantCodeRange.to}|${entry.systemPart}|${entry.apparatus}`;
}

function countDiff<T>(
  before: ReadonlyArray<T>,
  after: ReadonlyArray<T>,
  key: (entry: T) => string,
  same: (left: T, right: T) => boolean,
): CountDiff {
  const old = new Map(before.map((entry) => [key(entry), entry]));
  const next = new Map(after.map((entry) => [key(entry), entry]));
  let added = 0;
  let changed = 0;
  for (const [entryKey, entry] of next) {
    const previous = old.get(entryKey);
    if (previous === undefined) {
      added += 1;
    } else if (!same(previous, entry)) {
      changed += 1;
    }
  }
  const removed = [...old.keys()].filter((entryKey) => !next.has(entryKey)).length;
  return { added, changed, removed };
}

/** Unterschiede einer importierten Datei zur aktuellen Version; ohne Vorgänger ist alles neu. */
export function diffCatalog(
  previous: CatalogContent | undefined,
  parsed: ParsedCatalog,
): CatalogDiff {
  const before = previous ?? EMPTY_CONTENT;
  const oldTemplates = new Map(before.templates.map((template) => [template.pattern, template]));
  const added: Array<string> = [];
  const changed: Array<TemplateDiff> = [];
  let unchanged = 0;
  for (const template of parsed.templates) {
    const old = oldTemplates.get(template.pattern);
    if (old === undefined) {
      added.push(template.pattern);
      continue;
    }
    const changes = diffTemplates(old, template);
    const titleChanged = old.title !== template.title || old.category !== template.category;
    if (changes.length > 0 || titleChanged) {
      changed.push({ pattern: template.pattern, title: template.title, changes, titleChanged });
    } else {
      unchanged += 1;
    }
  }
  const nextPatterns = new Set(parsed.templates.map((template) => template.pattern));
  const removed = before.templates
    .map((template) => template.pattern)
    .filter((pattern) => !nextPatterns.has(pattern));

  const oldCombinations = new Map(
    before.combinations.map((entry) => [combinationKey(entry), entry]),
  );
  const nextCombinations = new Set(parsed.combinations.map(combinationKey));
  return {
    templates: { added, changed, removed, unchanged },
    combinations: {
      added: parsed.combinations.filter((entry) => !oldCombinations.has(combinationKey(entry))),
      retiring: before.combinations.filter(
        (entry) =>
          entry.status === "active" &&
          entry.origin === "master" &&
          !nextCombinations.has(combinationKey(entry)),
      ),
      reactivated: parsed.combinations.filter(
        (entry) => oldCombinations.get(combinationKey(entry))?.status === "retiring",
      ),
      keptFromRequests: before.combinations.filter(
        (entry) => entry.origin === "request" && !nextCombinations.has(combinationKey(entry)),
      ),
    },
    stateTexts: countDiff(
      before.stateTexts,
      parsed.stateTexts,
      (entry) => String(entry.reference),
      (left, right) => left.text === right.text,
    ),
    notificationClasses: countDiff(
      before.notificationClasses,
      parsed.notificationClasses,
      (entry) => String(entry.number),
      (left, right) => left.name === right.name,
    ),
    plantCodeRanges: countDiff(
      before.plantCodeRanges,
      parsed.plantCodeRanges,
      (entry) => `${entry.from}-${entry.to}`,
      (left, right) => left.name === right.name,
    ),
  };
}

const EMPTY_CONTENT: CatalogContent = {
  templates: [],
  stateTexts: [],
  notificationClasses: [],
  systemParts: [],
  apparatus: [],
  plantCodeRanges: [],
  combinations: [],
};

/**
 * Inhalt der neuen Version: Vorlagen behalten ihre Vorlagenversion, wenn sie unverändert sind, sonst +1 (Grundlage
 * für «veraltet», FA-405). Kombinationen aus der Datei sind aktiv; frühere aus der Mastervorlage, die fehlen, bleiben
 * als auslaufend. Kombinationen aus freigegebenen Anträgen bleiben, wie sie sind (geklärt am 8.12.2026).
 */
export function nextCatalogContent(
  previous: CatalogContent | undefined,
  parsed: ParsedCatalog,
  history: ReadonlyMap<string, number> = new Map(),
): CatalogContent {
  const before = previous ?? EMPTY_CONTENT;
  const templates = withTemplateVersions(before.templates, parsed.templates, history);
  const fromFile = new Set(parsed.combinations.map(combinationKey));
  const combinations: Array<CatalogCombinationEntry> = [
    ...parsed.combinations.map((entry) => ({
      ...entry,
      status: "active" as const,
      origin: "master" as const,
    })),
    ...before.combinations
      .filter((entry) => !fromFile.has(combinationKey(entry)))
      .map((entry) =>
        entry.origin === "request" ? entry : { ...entry, status: "retiring" as const },
      ),
  ];
  return {
    templates,
    stateTexts: parsed.stateTexts,
    notificationClasses: parsed.notificationClasses,
    systemParts: parsed.systemParts,
    apparatus: parsed.apparatus,
    plantCodeRanges: parsed.plantCodeRanges,
    combinations,
  };
}

/**
 * Vorlagenversionen gegenüber der letzten veröffentlichten Version: unverändert behält die Nummer, geändert +1.
 * Neue Muster beginnen bei 1; ein früher entferntes Muster, das zurückkehrt, zählt ab seiner höchsten bisherigen
 * Nummer weiter (`history`), damit Geräte darauf als veraltet erkannt werden (FA-405, PR-19).
 */
export function withTemplateVersions(
  previous: ReadonlyArray<CatalogTemplate>,
  templates: ReadonlyArray<CatalogTemplate>,
  history: ReadonlyMap<string, number> = new Map(),
): ReadonlyArray<CatalogTemplate> {
  const old = new Map(previous.map((template) => [template.pattern, template]));
  return templates.map((template) => {
    const before = old.get(template.pattern);
    if (before === undefined) {
      return { ...template, version: (history.get(template.pattern) ?? 0) + 1 };
    }
    const same =
      diffTemplates(before, template).length === 0 &&
      before.title === template.title &&
      before.category === template.category;
    return { ...template, version: same ? before.version : before.version + 1 };
  });
}

/** Bibliothek: Suche über Muster, Titel und Kategorie, optional auf eine Kategorie beschränkt (FA-555). */
export function searchTemplates<T extends Pick<CatalogTemplate, "pattern" | "title" | "category">>(
  templates: ReadonlyArray<T>,
  query: string,
  category?: string,
): ReadonlyArray<T> {
  const needle = query.trim().toLowerCase();
  return templates.filter(
    (template) =>
      (category === undefined || template.category === category) &&
      (needle === "" ||
        template.pattern.toLowerCase().includes(needle) ||
        template.title.toLowerCase().includes(needle) ||
        template.category.toLowerCase().includes(needle)),
  );
}
