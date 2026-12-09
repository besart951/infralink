import type { CatalogTemplate } from "./catalog-import.ts";
import type { TemplateChange } from "./deviation.ts";
import { diffTemplates } from "./deviation.ts";
import type { ObjectDataTemplate, TemplateObject } from "./model.ts";
import type { Result } from "./result.ts";
import { err, ok } from "./result.ts";
import { objectAddress } from "./template.ts";
import { addressWidth, HW_POINTS } from "./values.ts";

export const PROJECT_TEMPLATE_STATUSES = ["open", "confirmed"] as const;
/** Bestätigung durch Bauherr/MTE beim Prüfen (PR-18); jede Änderung setzt wieder «open» (ADR 0006). */
export type ProjectTemplateStatus = (typeof PROJECT_TEMPLATE_STATUSES)[number];

/** Variante 1 ist die Katalogvorlage selbst; Projektvorlagen beginnen bei 2 (FA-410). */
export const FIRST_PROJECT_VARIANT = 2;

/** Projektvorlage, wie sie die Fachlogik braucht (FA-409 bis FA-413). */
export type ProjectTemplate = {
  readonly pattern: string;
  readonly variant: number;
  readonly title: string;
  readonly category: string;
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: string;
  /** Eigene Revision; jede Änderung erhöht sie, Geräte zeigen dann «veraltet» (FA-405, FA-412). */
  readonly revision: number;
  /** Version der Katalogvorlage, aus der sie abgeleitet ist; leer bei neuem Apparat (FA-411). */
  readonly baseVersion: number | undefined;
  readonly objects: ReadonlyArray<TemplateObject>;
};

/** Anzeige, z. B. «AaaVerNN · Variante 2». */
export function projectTemplateLabel(pattern: string, variant: number): string {
  return `${pattern} · Variante ${variant}`;
}

/** Nächste freie Variante eines Musters im Projekt. */
export function nextProjectVariant(existing: Iterable<number>): number {
  let highest = FIRST_PROJECT_VARIANT - 1;
  for (const variant of existing) {
    highest = Math.max(highest, variant);
  }
  return highest + 1;
}

/**
 * Die Projektvorlage in der Form einer Katalogvorlage: so materialisieren Feldgeräte sie wie jede Vorlage.
 * Die Version ist die Revision der Projektvorlage (ADR 0006).
 */
export function asCatalogTemplate(template: ProjectTemplate): CatalogTemplate {
  const common = {
    pattern: template.pattern,
    title: template.title,
    version: template.revision,
    objects: template.objects,
    category: template.category,
    systemPart: template.systemPart,
    apparatus: template.apparatus,
    position: template.position,
  };
  // Ohne Basis ist der Apparat neu (FA-411): bis B3 ihn kennt, nennt ihn der Titel der Projektvorlage.
  return template.baseVersion === undefined ? { ...common, apparatusName: template.title } : common;
}

/**
 * Unterschiede zur Katalogvorlage für PR-18: entfernte, hinzugefügte und geänderte Objekte. Ohne Basis
 * (neuer Apparat) sind alle Objekte hinzugefügt.
 */
export function projectTemplateChanges(
  base: ObjectDataTemplate | undefined,
  template: ProjectTemplate,
): ReadonlyArray<TemplateChange> {
  const own: ObjectDataTemplate = {
    pattern: template.pattern,
    title: template.title,
    version: template.revision,
    objects: template.objects,
  };
  return diffTemplates(base ?? { ...own, objects: [] }, own);
}

export type ProjectTemplateError =
  | { readonly code: "EMPTY" }
  | { readonly code: "DUPLICATE_ADDRESS"; readonly address: string }
  | { readonly code: "ADDRESS_RANGE"; readonly address: string }
  | { readonly code: "HW_POINTS"; readonly address: string };

/**
 * Objekte einer Projektvorlage prüfen: mindestens eines, jede Adresse einmal, zweistellig bzw. bei NC dreistellig,
 * HW-Punkte als Anzahl ≥ 0 (PR-20).
 */
export function checkProjectTemplateObjects(
  objects: ReadonlyArray<TemplateObject>,
): Result<undefined, ProjectTemplateError> {
  if (objects.length === 0) {
    return err({ code: "EMPTY" });
  }
  const seen = new Set<string>();
  for (const object of objects) {
    const address = objectAddress(object.type, object.address);
    if (seen.has(address)) {
      return err({ code: "DUPLICATE_ADDRESS", address });
    }
    seen.add(address);
    const highest = 10 ** addressWidth(object.type) - 1;
    if (!Number.isInteger(object.address) || object.address < 1 || object.address > highest) {
      return err({ code: "ADDRESS_RANGE", address });
    }
    const invalid = HW_POINTS.some((point) => {
      const count = object.hwPoints[point] ?? 0;
      return !Number.isInteger(count) || count < 0;
    });
    if (invalid) {
      return err({ code: "HW_POINTS", address });
    }
  }
  return ok(undefined);
}

/** Ergebnis von `rebaseProjectTemplate`. */
export type ProjectTemplateRebase = {
  readonly objects: ReadonlyArray<TemplateObject>;
  /** Objekte, die im Projekt geändert sind und sich auch in der Basis ändern: sie bleiben wie im Projekt. */
  readonly kept: ReadonlyArray<string>;
};

function key(object: TemplateObject): string {
  return objectAddress(object.type, object.address);
}

/** Inhalt eines Vorlagenobjekts als vergleichbarer Text: Schlüssel sortiert, leere HW-Punkte weggelassen. */
export function templateObjectKey(object: TemplateObject): string {
  const hwPoints = Object.fromEntries(
    HW_POINTS.flatMap((point) => {
      const count = object.hwPoints[point] ?? 0;
      return count === 0 ? [] : [[point, count]];
    }),
  );
  const entries = Object.entries({ ...object, hwPoints })
    .filter(([, value]) => value !== undefined)
    .toSorted(([left], [right]) => left.localeCompare(right));
  return JSON.stringify(entries);
}

function sameObject(left: TemplateObject, right: TemplateObject): boolean {
  return templateObjectKey(left) === templateObjectKey(right);
}

/** Gleiche Objekte, unabhängig von Schlüsselreihenfolge und leeren Angaben: dann braucht es keine neue Revision. */
export function sameTemplateObjects(
  left: ReadonlyArray<TemplateObject>,
  right: ReadonlyArray<TemplateObject>,
): boolean {
  return (
    left.length === right.length &&
    left.every((object, index) => {
      const other = right[index];
      return other !== undefined && sameObject(object, other);
    })
  );
}

/**
 * Neuere Basis bewusst übernehmen (FA-413): Änderungen der Basis gelten, wo das Projekt das Objekt nicht angepasst
 * hat. Im Projekt entfernte Objekte bleiben entfernt, eigene Objekte bleiben, in der Basis entfernte fallen weg.
 */
export function rebaseProjectTemplate(
  previousBase: ObjectDataTemplate,
  nextBase: ObjectDataTemplate,
  objects: ReadonlyArray<TemplateObject>,
): ProjectTemplateRebase {
  const before = new Map(previousBase.objects.map((object) => [key(object), object]));
  const own = new Map(objects.map((object) => [key(object), object]));
  const result: Array<TemplateObject> = [];
  const kept: Array<string> = [];
  for (const next of nextBase.objects) {
    const address = key(next);
    const old = before.get(address);
    const mine = own.get(address);
    if (old === undefined) {
      result.push(mine ?? next);
    } else if (mine !== undefined) {
      if (sameObject(mine, old)) {
        result.push(next);
      } else {
        result.push(mine);
        if (!sameObject(old, next)) {
          kept.push(address);
        }
      }
    }
  }
  for (const object of objects) {
    const address = key(object);
    if (!before.has(address) && !nextBase.objects.some((next) => key(next) === address)) {
      result.push(object);
    }
  }
  return { objects: result, kept };
}

/** Muster wie «AaaUlhNN» oder «R01Ulh01»: Anlageteil (3), Apparat (3), Position (NN oder zwei Ziffern). */
const PATTERN = /^([A-Z][A-Za-z0-9]{2})([A-Z][a-z]{2})(NN|\d{2})$/;

export type PatternParts = {
  readonly systemPart: string;
  readonly apparatus: string;
  readonly position: string;
};

/** Muster einer neuen Projektvorlage zerlegen (FA-411). */
export function parseTemplatePattern(
  pattern: string,
): Result<PatternParts, { readonly code: "PATTERN"; readonly pattern: string }> {
  const match = PATTERN.exec(pattern);
  const [, systemPart, apparatus, position] = match ?? [];
  return systemPart === undefined || apparatus === undefined || position === undefined
    ? err({ code: "PATTERN", pattern })
    : ok({ systemPart, apparatus, position });
}
