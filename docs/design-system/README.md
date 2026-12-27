# InfraLink Design System

> `tokens.css` wird mit `node docs/design-system/build-tokens.mjs` aus `tokens.json` erzeugt: jede Farbe als `--name-light`, `--name-dark` und `--name: light-dark(…)`. Das Farbschema steht in `<meta name="color-scheme">` (`light dark`, `light` oder `dark`).
>
> Kopie des Artefakts [InfraLink Design System](https://claude.ai/artifact/Qzcse3RZzKFwNVmUAZdLeN) für dieses Repository. Dateien hier: `tokens.json` (Quelle), `tokens.css` (daraus erzeugt), `components.css` (Referenz-Styles, Präfix `il-`), `components.d.ts` (Props), `reference-bundle.js` (Referenzumsetzung ohne Build, nur zum Nachschlagen). Änderungen zuerst im Artefakt, dann hierher kopieren.

InfraLink ist ein Engineering-Werkzeug für GA-Objektlisten: dicht, ruhig und präzise wie ein Code-Editor. Feldgeräte sind die «Dateien», BACnet-Objekte ihre «Zeilen». Dieses System hält die Tokens, Styles und Komponenten des Prototyps fest, damit jede neue Ansicht gleich aussieht.

Quelle ist der HTML-Prototyp «BACnet Studio – GA-Objektliste» (Dezember 2026). Werte sind aus ihm übernommen; das helle Theme ist daraus abgeleitet.

## Grundsätze

- **Dunkel und hell gleichwertig.** Das Theme folgt der Systemeinstellung; im Benutzermenü lässt sich «Hell» oder «Dunkel» festlegen. Der Prototyp ist dunkel entworfen, das helle Theme daraus abgeleitet.
- **Dichte vor Luft.** Feldgeräte sind flache Tabellenzeilen. Auf Desktop-Geräten mit präzisem Zeiger verwendet die Controlleransicht 11–12px für die kompakte Übersicht und mindestens 24px hohe Bedienelemente. Bei Touch-Eingabe erhalten die Hauptaktionen grössere Ziele.
- **Farbe heisst etwas.** Indigo im hellen und Blau im dunklen Modus kennzeichnen Aktionen und Auswahl. Die Typfarben (`type-*`) kennzeichnen BACnet-Objekttypen, Amber steht für Hardware-Datenpunkte und SPS, Rot für Alarm und Löschen, Violett für Unternehmer-Felder. Die sechs Farben `plan-zone-*` ordnen Räume und Antriebe ihren Regelzonen zu. Im Plan kennzeichnen eckige Nummern Planräume und runde Nummern Positionen. Keine dekorativen Farben, keine Verläufe.
- **Codes.** Ausführliche Objektnamen, Adressen und Eingaben in JetBrains Mono. Der Baum und die kompakte Gerätetabelle verwenden Inter. Zähler haben gleich breite Ziffern.
- **Native Plattform zuerst.** `<dialog>`, Popover, `:has()` und Container Queries vor Bibliotheken; im Zweifel gilt die Modern Web Guidance, Baseline-Ziel «Widely available».

## Farben

Alle Farben sind Tokens (`var(--name)`), nie Hex im Komponentencode.

| Rolle | Tokens |
| --- | --- |
| Flächen | `bg-base` (App und Header), `bg-panel` (Panels, Dialoge, Inputs), `bg-hover`, `bg-inset` (aufgeklappte Objekttabelle) |
| Linien | `line` (Hairlines, Ränder), `line-strong` (Hover, Toasts) |
| Text | `ink` (Namen), `ink-soft` (Fliesstext), `ink-muted` (Meta), `ink-faint` (Labels, Platzhalter) |
| Aktion | `accent`, `accent-hover`, `accent-ink` (Akzenttext), `accent-soft` (Auswahl), `on-accent` |
| Status | `ok`/`ok-soft`, `bad`/`bad-soft`, `warn`/`warn-soft` |
| Fachlich | `sps` (SPS im Pfad), `cabinet` (Schaltschrank-Icon), `role-u`/`role-u-soft` (Unternehmer) |
| BACnet-Typen | `type-ai` … `type-mv`, `type-ca`, `type-ee`, `type-sc`, `type-other` (LP, NC, TL) |

Das Kontrastziel für normalen Text beträgt in beiden Modi mindestens 4.5:1. Die Auswahl ist zusätzlich am Seitenstreifen, an der Unterstreichung oder am Rahmen erkennbar. Die Typenleiste enthält immer Typcode und Anzahl. Tastaturfokus, Auswahl und beide Farbschemata im Browser prüfen.

## Typografie

Inter für die Oberfläche, JetBrains Mono für Codes, beide von Google Fonts.

| Stil | Grösse | Verwendung |
| --- | --- | --- |
| `text-heading` | 18/600 | Titel der Controlleransicht |
| `text-name` | 16/600 | App-Name |
| `text-label` | 13/500 | Paneltitel |
| `text-body` | 12/400 | Bedienelemente und Kurztexte |
| `text-note` | 11/400 | Baum, kompakte Übersicht und Statusangaben |
| `text-micro` | 10/400 | Zusatzangaben und Typ-Badges |
| `title` | 14/600 | Dialogtitel |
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
- Der Header ist mindestens 48px hoch. Links beansprucht der Explorer 19,1 % bis maximal 288px, rechts der Katalog 24,4 % bis maximal 360px. Bei weniger als 1160px öffnet sich der Katalog als Schublade. Unter 1000px wird auch der Explorer zur Schublade und die Bereichsnavigation erhält eine eigene Zeile.
- Bedienelemente `size-control` 30px, klein `size-control-sm` 24px.

## Aufbau einer Ansicht

1. **Header** mit InfraLink, Mandantenwahl, Bereichen, Meldungen zur Live-Verbindung, Bedienhilfe und Kontomenü mit Initialen.
2. **Explorer** mit Projektfilter, Suche und Baum aus Gebäudegruppe, Schaltschrank, SPS und Anlagen. Ausgewählte Knoten sind auch beim Direkteinstieg sichtbar.
3. **Hauptspalte** mit Pfad, Controller, Aktionen, Entwurfshinweis und Prüfstatus. Die `TypeRail` zeigt in der kompakten Darstellung gleich hohe Filter mit der Anzahl pro Typ. Die Filter «Abweichungen» und «Fehler» zählen die passenden Objekte. Die offene Prüfung zählt einzelne Abweichungen und Varianten nach PR-18. Im Tabellenmodus gruppiert `FieldDeviceRow` die Gerätezeile und ihre aufklappbare Objekttabelle in einem `tbody`. In der zweiten Spalte steht die Zuständigkeit des Feldgeräts (P oder U) vor dem Systempräfix. Die Zuständigkeit eines einzelnen Objekts kann abweichen. Auf schmalen Flächen stehen System und Variante unter der Gerätekennung.
4. **Katalog** mit Suche und Kategorien. Jeweils 40 weitere Einträge laden und den Fokus auf die erste neue Vorlage setzen.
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

Linien-Icons auf 24er-Raster mit runden Enden und `currentColor`. Ausserhalb des Arbeitsbereichs gelten 14px und 2px Strichstärke. Der Schriftzug «InfraLink» steht in Inter 600 neben dem Netzwerkzeichen in Akzentfarbe auf transparentem Grund (`size-control-sm`, Strichstärke 1.5). In der Kopfzeile verwenden die Aktionen `space-4` mit Strichstärke 1.65 und der Explorer 1.6.

## Barrierefreiheit

WCAG 2.1 AA als Ziel. Typ-Farben sind nie das einzige Merkmal: Der Typcode steht immer im Badge. Icon-Buttons haben ein `label`, Toggles einen Namen, Dialoge einen Titel. Bewegung entfällt bei `prefers-reduced-motion`.
