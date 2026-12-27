# InfraLink Design System

> `tokens.css` wird mit `node docs/design-system/build-tokens.mjs` aus `tokens.json` erzeugt: jede Farbe als `--name-light`, `--name-dark` und `--name: light-dark(…)`. Das Farbschema steht in `<meta name="color-scheme">` (`light dark`, `light` oder `dark`).
>
> Kopie des Artefakts [InfraLink Design System](https://claude.ai/artifact/Qzcse3RZzKFwNVmUAZdLeN) für dieses Repository. Dateien hier: `tokens.json` (Quelle), `tokens.css` (daraus erzeugt), `components.css` (Referenz-Styles, Präfix `il-`), `components.d.ts` (Props), `reference-bundle.js` (Referenzumsetzung ohne Build, nur zum Nachschlagen). Änderungen zuerst im Artefakt, dann hierher kopieren.

InfraLink ist ein Engineering-Werkzeug für GA-Objektlisten: dicht, ruhig und präzise wie ein Code-Editor. Feldgeräte sind die «Dateien», BACnet-Objekte ihre «Zeilen». Dieses System hält die Tokens, Styles und Komponenten des Prototyps fest, damit jede neue Ansicht gleich aussieht.

Quelle ist der HTML-Prototyp «BACnet Studio – GA-Objektliste» (Dezember 2026). Werte sind aus ihm übernommen; das helle Theme ist daraus abgeleitet.

## Grundsätze

- **Dunkel und hell gleichwertig.** Das Theme folgt der Systemeinstellung; im Benutzermenü lässt sich «Hell» oder «Dunkel» festlegen. Der Prototyp ist dunkel entworfen, das helle Theme daraus abgeleitet.
- **Dichte vor Luft.** 12–13px Text, 30px Bedienelemente, Hairlines statt Karten. Keine Karte in einer Karte: Feldgeräte sind flache Zeilen mit Trennlinie.
- **Farbe heisst etwas.** Akzentblau nur für Aktion und Auswahl. Die Typfarben (`type-*`) kennzeichnen BACnet-Objekttypen, Amber steht für Hardware-Datenpunkte und SPS, Rot für Alarm und Löschen, Violett für Unternehmer-Felder. Die sechs Farben `plan-zone-*` ordnen Räume und Antriebe ihren Regelzonen zu. Im Plan kennzeichnen eckige Nummern Planräume und runde Nummern Positionen. Keine dekorativen Farben, keine Verläufe.
- **Codes sind Mono.** Alles, was eine Nummer oder ein Kürzel ist (Anlage 2111, R03Vtl14, IP, Object Name), steht in JetBrains Mono; Fliesstext in Inter.
- **Native Plattform zuerst.** `<dialog>`, Popover, `:has()` und Container Queries vor Bibliotheken; im Zweifel gilt die Modern Web Guidance, Baseline-Ziel «Widely available».

## Farben

Alle Farben sind Tokens (`var(--name)`), nie Hex im Komponentencode.

| Rolle | Tokens |
| --- | --- |
| Flächen | `bg-base` (App), `bg-panel` (Header, Panels, Dialoge, Inputs), `bg-hover`, `bg-inset` (aufgeklappte Objekttabelle) |
| Linien | `line` (Hairlines, Ränder), `line-strong` (Hover, Toasts) |
| Text | `ink` (Namen), `ink-soft` (Fliesstext), `ink-muted` (Meta), `ink-faint` (Labels, Platzhalter) |
| Aktion | `accent`, `accent-hover`, `accent-ink` (Akzenttext), `accent-soft` (Auswahl), `on-accent` |
| Status | `ok`/`ok-soft`, `bad`/`bad-soft`, `warn`/`warn-soft` |
| Fachlich | `sps` (SPS im Pfad), `cabinet` (Schaltschrank-Icon), `role-u`/`role-u-soft` (Unternehmer) |
| BACnet-Typen | `type-ai` … `type-mv`, `type-other` (CA, EE, LP, NC, SC, TL) |

Alle Text- und Akzentfarben erreichen auf ihren Flächen mindestens 4.5:1 in beiden Themes: weisser Text auf `accent` 5.2:1, `ink-faint` mindestens 4.8:1. Gegenüber dem Prototyp sind dafür `accent` im dunklen Theme (#3b82f6 → #2563eb) und `ink-faint` (dunkel #71717a → #85858e, hell → #6a6a73) angepasst. Die Objekttyp-Badges stehen auf ihrer eigenen Farbe zu 15 %; im hellen Theme sind dafür `type-ai`, `type-av`, `type-bi`, `type-bo`, `type-bv`, `type-mi` und `type-mo` dunkler (Stufe 800), damit sie auch auf Hover- und Auswahlflächen 4.5:1 erreichen (axe im Browser, 9.12.2026).

## Typografie

Inter für die Oberfläche, JetBrains Mono für Codes, beide von Google Fonts.

| Stil | Grösse | Verwendung |
| --- | --- | --- |
| `title` | 14/600 | App-Name, Dialogtitel |
| `heading` | 13/600 | Panel- und Feldgerätenamen |
| `body` | 13/400 | Standardtext |
| `small` | 12/400 | Tabellen, Buttons, Pfad |
| `meta` | 11/400 | Meta-Zeilen, Zustandstexte |
| `label` | 11/600, Versalien, 0.05em | Abschnittslabels (ANLAGEN-EXPLORER) |
| `code` | Mono 12/500 | Kürzel, Codes |
| `code-small` | Mono 11/400 | Object Names, Adressen |
| `code-micro` | Mono 10/600 | Typ-Badges, Flags |

## Abstände, Radien, Masse

- Raster 4px: `space-1` 4, `space-2` 8, `space-3` 12, `space-4` 16, `space-6` 24; `space-indent` 40 für Tabellenzeilen unter einem Feldgerät.
- Radien: `radius-sm` 4 (Badges, Chips, Tags), `radius-md` 6 (Buttons, Inputs, Baumknoten), `radius-lg` 10 (Dialoge), `radius-pill` (Toggle).
- Layout: Header `size-header` 48px, Explorer links `size-explorer` 288px, Katalog rechts `size-catalog` 360px, Hauptspalte flexibel. Unter 1280px wird der Katalog zur Schublade, unter 1000px auch der Explorer.
- Bedienelemente `size-control` 30px, klein `size-control-sm` 24px.

## Aufbau einer Ansicht

1. **Header**: Logo-Schriftzug, globale Zähler in Mono, rechts «CSV kopieren» (secondary) und «AT Funktionen» (accent).
2. **Explorer** (`PanelHeader` + `SearchInput` + `Tree` mit `TreeNode`): Gebäudegruppe → Schaltschrank → SPS → Anlage; nur Anlagen sind auswählbar.
3. **Hauptspalte**: `Breadcrumb` + primärer Button, `MetaBar`, `TypeRail`; darunter Filterleiste (`SearchInput` + `Chip`) und die Liste der `FieldDeviceRow`s mit `ObjectTable`.
4. **Katalog** (`PanelHeader` + `SearchInput` + `Chip`-Kategorien + `TemplateCard`s).
5. **Dialoge** (`Dialog` + `Field`) und **Toasts** (`Toast`) unten rechts.

## Komponenten

`components/bundle.js` stellt alle Komponenten als `window.InfraLink` bereit (React 18), `components/bundle.css` die Styles mit Präfix `il-`, `components/index.d.ts` die Props. In der App (Vite+, React, TypeScript) werden sie als echte React-Komponenten mit denselben Namen, Props, Klassen und Tokens umgesetzt.

| Gruppe | Komponenten |
| --- | --- |
| Actions | `Icon`, `Button`, `IconButton` |
| Inputs | `SearchInput`, `Field`, `InlineInput`, `Toggle`, `Chip` |
| Data | `TypeBadge`, `Flag`, `Tag`, `TypeRail`, `MetaBar` |
| Navigation | `Tree`, `TreeNode`, `Breadcrumb` |
| Layout | `PanelHeader` |
| Domain | `FieldDeviceRow`, `ObjectTable`, `TemplateCard` |

`ObjectTable.renderFlags` bündelt die Kennzeichen einer Objektzeile inklusive P/U in einer einzigen Detailaktion. Kurzhilfe über Hover und Tastaturfokus, längere Vergleiche über «Details» im Dialog. Ohne die Option bleiben die Kennzeichen in Vorschauen statisch.
| Feedback | `Dialog`, `Toast`, `EmptyState`, `DraftStatus` |

`Field` verwendet bei `onMultilineChange` ein mehrzeiliges Textfeld. Beschriftung und Fehlermeldung verhalten sich wie bei der einzeiligen Variante. `dirty` markiert eine Änderung im offenen Entwurf.

`DraftStatus` zeigt die Anzahl der geänderten Felder in einer Liste oder den Bearbeitungsstand im Dialog. Der Hinweis auf die Lebensdauer im Tab bleibt auch ohne Änderungen sichtbar, damit das erste Tippen die Eingabe nicht verschiebt. Die Web-App ergänzt damit die statische Vorschau.

Regeln, die für alle gelten:

- Genau ein primärer Button pro Ansicht oder Dialog.
- Inline-Bearbeitung in Listen mit Entwurfsstand, markierten Änderungen (`InlineInput dirty`) und «Alle speichern»; nie Speichern pro Feld.
- Ein `InlineInput` ohne Änderung hat einen transparenten Rahmen. Beim Darüberfahren zeigt er einen Rahmen in `ink-muted`. Tastaturfokus bleibt als eigener 2px-Ring in `accent-ink` sichtbar. Schreibgeschützte Felder haben einen gepunkteten Rahmen und `bg-inset`.
- `dirty` markiert den Entwurf mit Rahmen und Innenstrich in `warn`. Bei `aria-invalid="true"` hat der gestrichelte Rahmen in `bad` Vorrang. Innenstrich und Fokusring bleiben sichtbar. Die Meldung unter dem Feld über `aria-describedby` verknüpfen, ohne zweite Live-Ansage. Nach der Korrektur nur die Fehlerzuordnung entfernen.
- Im Windows-Kontrastmodus ersetzt eine Doppellinie den Innenstrich. Beim Speicherversuch den Fokus zum Formatfehler führen. Bleibt der Fokus auf dem Feld oder meldet der Server einen Fehler, übernimmt die zentrale Meldungsregion die Ansage.
- Bei `FieldDeviceRow` bleiben Gerätecode, Name und Unterzeile schon in der geschlossenen Zeile sichtbar. Reicht der Platz nicht aus, brechen die Texte um. Der Aufklappknopf verweist mit `aria-describedby` auf die Unterzeile. Die App ergänzt die einzeilige Referenz aus `components.css` lokal um `il-fd-labels` und die Umbruchregeln aus [field-device-row.css](../../apps/web/src/design-system/field-device-row.css).
- Zeilenaktionen erscheinen beim Darüberfahren, auf Touch-Geräten immer.
- Grosse Objektlisten laden seitenweise oder virtualisiert.
- Jedes Bedienelement ist per Tastatur erreichbar und hat einen sichtbaren Fokus (`accent`, 2px).

## Inhalt und Sprache

- Deutsch (de-CH): «ss» statt «ß», Anführungszeichen «…», Dezimalpunkt, Tausender mit Apostroph (100'000).
- Buttons: Verb zuerst, kurz («Kopieren & Erstellen», «Zur Prüfung einreichen»).
- Fachbegriffe wie im Pflichtenheft: Gebäudegruppe, Schaltschrank, SPS-Controller, Anlage, Feldgerät, BACnet-Objekt, Anlageteil, Apparat.
- Toasts nennen das Objekt: «Feldgerät «R03Vtl14» mit 5 BACnet-Objekten erstellt».
- Kein Emoji.

## Iconografie

Linien-Icons auf 24er-Raster, 2px Strich, runde Enden, `currentColor`, angezeigt mit 14px (`Icon`). Gefärbt wird über den Container. Es gibt kein Logo: Der Schriftzug «InfraLink» steht in Inter 600 neben einem quadratischen `accent-soft`-Feld mit dem SPS-Icon.

## Barrierefreiheit

WCAG 2.1 AA als Ziel. Typ-Farben sind nie das einzige Merkmal: Der Typcode steht immer im Badge. Icon-Buttons haben ein `label`, Toggles einen Namen, Dialoge einen Titel. Bewegung entfällt bei `prefers-reduced-motion`.
