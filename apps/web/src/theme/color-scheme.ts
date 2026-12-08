/**
 * Farbschema nach Modern Web Guidance «dark-mode-toggle»: ohne gespeicherte Wahl folgt die App dem System
 * (`light dark`); «Hell» oder «Dunkel» stehen in localStorage und im <meta name="color-scheme">. Das Skript in
 * index.html setzt die Wahl vor dem ersten Zeichnen.
 */
const COLOR_SCHEMES = ["light dark", "light", "dark"] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

const STORAGE_KEY = "color-scheme";

function meta(): HTMLMetaElement | null {
  return document.querySelector('meta[name="color-scheme"]');
}

function isColorScheme(value: string | null | undefined): value is ColorScheme {
  return COLOR_SCHEMES.some((scheme) => scheme === value);
}

export function currentColorScheme(): ColorScheme {
  const content = meta()?.content;
  return isColorScheme(content) ? content : "light dark";
}

/** Wahl übernehmen; «System» entfernt den gespeicherten Wert. Ohne localStorage gilt sie bis zum Neuladen. */
export function setColorScheme(scheme: ColorScheme): void {
  const element = meta();
  if (element !== null) {
    element.content = scheme;
  }
  try {
    if (scheme === "light dark") {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, scheme);
    }
  } catch {
    // Speicher gesperrt (z. B. Website-Daten blockiert): Darstellung gilt trotzdem für diese Seite.
  }
}

/** Wahl aus einem anderen Tab übernehmen. */
export function followOtherTabs(onChange: (scheme: ColorScheme) => void): () => void {
  function listener(event: StorageEvent) {
    if (event.key !== STORAGE_KEY) {
      return;
    }
    const scheme = isColorScheme(event.newValue) ? event.newValue : "light dark";
    const element = meta();
    if (element !== null) {
      element.content = scheme;
    }
    onChange(scheme);
  }
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

/** Systemeinstellung, für die Anzeige «System (aktuell dunkel)». */
export function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
