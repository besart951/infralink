# AGENTS.md – InfraLink

Anweisungen für alle Coding-Agents (Claude Code, Codex, Gemini CLI, Copilot u. a.) in diesem Repository.

## Projekt

InfraLink ersetzt die Excel-Datei «Beilage B5 GA-Masterobjektliste FZAG» durch eine mehrmandantenfähige Webanwendung für Gebäudeautomation: Gebäudegruppen, Schaltschränke, SPS-Controller, Anlagen, Feldgeräte und BACnet-Objekte. Erster Mandant ist die Flughafen Zürich AG (MTE).

**Massgebend ist das Pflichtenheft: [`docs/pflichtenheft.md`](docs/pflichtenheft.md).** Bei Widerspruch zwischen Code, Prototyp und Pflichtenheft gilt das Pflichtenheft. Bei fachlichen Regeln ist die fertige Excel-Referenzliste 228 1111 00 führend: Widerspricht ihr eine Regel im Pflichtenheft, zuerst nachfragen und das Pflichtenheft nachführen. Referenziere Anforderungs-IDs (`FA-501`, `PR-06`, `NFA-102`) in Commits, PRs und Tests.

Stand: Requirements abgeschlossen, Architektur in [ADR 0001](docs/adr/0001-backend-datenbank-auth-hosting.md), [ADR 0002](docs/adr/0002-monorepo-datenzugriff-api-frontend.md), [ADR 0003](docs/adr/0003-konten-mandanten-rechte.md) und [ADR 0004](docs/adr/0004-echtzeit-protokoll-sichtbarkeit-sperre.md) festgelegt. Das Monorepo ist aufgesetzt (Web-Shell, NestJS mit Health-Endpunkt, erste Fachfunktion); die Fachlogik folgt. Offene Punkte stehen im Pflichtenheft, Kapitel 9.2. Triff dort keine eigenen Annahmen, sondern frag nach.

## Stack

- **Toolchain: Vite+ (`vp`)** – Dev-Server, Build, Lint (Oxlint), Format (Oxfmt), Tests (Vitest) und Tasks aus einer CLI. Keine separaten ESLint-, Prettier- oder Jest-Setups einführen.
- **Frontend: React + TypeScript** (strict).
- **Backend: TypeScript mit NestJS** als modularer Monolith, ein Modul pro Fachbereich. Klassen mit Dependency Injection für Services und Repositories; Fachlogik als reine Funktionen in einem gemeinsamen Paket für Frontend und Backend.
- **Datenbank: PostgreSQL** mit `tenant_id` auf jeder Mandantentabelle plus Row Level Security, Spalte `version` für optimistische Sperre.
- **Anmeldung: Better Auth** (MIT, selbst betrieben): Entra ID per OIDC, Magic Link per SMTP, nur eingeladene Konten. Konten sind mandantenübergreifend, Firma und Rolle gelten pro Mandant; Mandant pro Anfrage im Header `X-Tenant-Id`, geprüft durch `TenantGuard` (ADR 0003). Keine kostenpflichtigen Auth-Dienste einführen.
- **Echtzeit: WebSocket.** Live-Updates über Outbox-Tabelle `domain_event` und PostgreSQL `LISTEN/NOTIFY`; Sperre pro Feldgerät (FA-706, FA-707, FA-708).
- **Hosting: Infomaniak VPS** (Schweiz), Docker Compose. Kein Code, der an einen bestimmten Cloud-Anbieter bindet.
- **Monorepo** (pnpm-Workspaces, Tasks über `vp`): `apps/web` (React), `apps/api` (NestJS), `packages/domain` (reine Fachlogik ohne React/NestJS/Drizzle), `packages/api-client` (aus OpenAPI generiert). Abhängigkeiten nur `apps/*` → `packages/*`.
- **Datenzugriff: Drizzle** mit Migrationen (drizzle-kit). Pro Aggregat eine Repository-Klasse; Services greifen nie direkt auf Drizzle zu. Jede Anfrage setzt in ihrer Transaktion zuerst die Mandanten-ID für RLS.
- **API: REST + OpenAPI**, Validierung mit Zod über `@Body({ schema })`, Fehler als `ApiErrorBody` (`apiError()` in Controllern, nie in Services). Das Frontend nutzt nur den generierten Client `@infralink/api-client`; nach API-Änderungen `vp run --filter @infralink/api openapi:export` und `vp run --filter @infralink/api-client generate`. Outbox-Ereignisse bleiben 7 Tage.
- **Frontend-Bibliotheken:** TanStack Query (Serverdaten, Live-Ereignisse), TanStack Router, TanStack Table + Virtual (headless, Markup aus dem Design System). Entwürfe als lokaler State, getrennt vom Query-Cache. Keine fertigen UI-Kits oder Grids einführen.
- **Tests:** Fachlogik mit Vitest ohne Datenbank; Backend-Integrationstests gegen echtes PostgreSQL mit Testcontainers.
- Neue Architekturentscheide als weiteres ADR unter `docs/adr/`, nicht stillschweigend im Code.

Installation von `vp` (einmalig, global):

```sh
# Windows (PowerShell)
irm https://vite.plus/ps1 | iex
# macOS / Linux
curl -fsSL https://vite.plus | bash
```

Befehle:

| Zweck | Befehl |
| --- | --- |
| Abhängigkeiten installieren | `vp install` |
| Frontend und Backend starten | `vp run dev` |
| PostgreSQL lokal | `docker compose up -d` (vorher `.env` aus `.env.example`) |
| Format, Lint und Typen prüfen | `vp check` |
| Tests (alle Pakete) | `vp test` |
| Builds (alle Pakete) | `vp run -r build` |
| Architekturgrenzen (dependency-cruiser) | `vp run architecture:check` |
| Ungenutzte Exporte, Dateien, Abhängigkeiten (Knip) | `vp run knip` |
| Alles wie in der CI | `vp run ready` |
| Git-Hooks und Agent-Integration | `vp config` |
| Checks auf gestagten Dateien | `vp staged` |

Bei Optionen, die hier fehlen: `vp help <befehl>` lesen statt raten. Vite+ entwickelt sich schnell; installierte Version mit `vp --version` prüfen.

Vor jedem Abschluss einer Aufgabe: `vp check` und `vp test` müssen grün sein.

NestJS-Eigenheit: Klassen, die per Konstruktor injiziert werden, normal importieren, nie mit `import type`. Die Decorator-Metadaten brauchen sie zur Laufzeit; die Lint-Regel `consistent-type-imports` ist für `apps/api` deshalb aus.

## Fachmodell (Kurzfassung)

Details und alle Regeln: Pflichtenheft, Kapitel 3 und 5.

```
Gebäudegruppe (228) ──n:m── IWS-Code (B15 → B015 im Namen)
  └─ Schaltschrank (228 1111 00)
       ├─ Anlage (228 2111) ── Raum/Zone (R03 = 1-146)
       └─ SPS-Controller (A, B, C … → GA-Gerät AAA, BAA)
            ├─ steuert n Anlagen
            ├─ MS/TP-Gerät (2. Buchstabe)
            └─ Feldgerät (gehört zu Controller + Anlage, erzeugt aus Vorlage)
                 └─ BACnet-Objekt
```

Invarianten, die der Code nie verletzen darf:

- Ein SPS-Controller existiert nur in einem Schaltschrank.
- Die Raum-Nr. gehört zum Feldgerät, nie zum BACnet-Objekt.
- HW-Punkte als Anzahl pro Typ (DO, AO, DI, AI) am BACnet-Objekt, wie Excel-Spalten AP–AS (BO01 Freigabe DO 1 + DI 1, MI01 Betriebswahl DI 3, PR-20).
- Objektadresse zweistellig, bei NC dreistellig = Meldeklasse (`_NC007`).
- Object Name ist eindeutig pro Controller und folgt dem Namensschema des Mandanten: `B015_228_2111_BAA_R03Vtl14_AO01`.
- Anlageteil + Apparat sind nur in Kombinationen wählbar, die B4 für den Anlageart-Bereich definiert.
- BACnet-Objekte werden gespeichert (materialisiert), nicht bei jedem Aufruf aus der Vorlage berechnet. Feldgeräte merken sich Vorlagenversion und Abweichungen.
- Kataloge (Vorlagen, B2, B3, B4) sind versioniert; veröffentlichte Versionen sind unveränderlich.
- Mandantentrennung, Rechte und Statusübergänge werden serverseitig durchgesetzt, nie nur in der UI.
- Jede schreibende Transaktion schreibt ihr Live-Ereignis in dieselbe Transaktion (Outbox); Massenänderungen als ein Ereignis mit Geltungsbereich.
- Schreibzugriffe auf ein Feldgerät oder seine BACnet-Objekte prüfen serverseitig, ob die Sperre beim Anfragenden liegt. Die WebSocket-Verbindung ist nur Anzeige.

Bezeichner im Code auf Englisch. Vorschlag für die Zuordnung (bei Bedarf im ADR anpassen):

| Fachbegriff | Code |
| --- | --- |
| Gebäudegruppe | `BuildingGroup` |
| IWS-Code | `IwsCode` |
| Schaltschrank | `ControlCabinet` |
| Anlage | `Plant` |
| SPS-Controller | `SpsController` |
| MS/TP-Gerät | `MstpDevice` |
| Raum/Zone | `Room` |
| Feldgerät | `FieldDevice` |
| BACnet-Objekt | `BacnetObject` |
| Vorlage (Definition AT Funktionen) | `ObjectDataTemplate` |
| Anlageteil / Apparat | `SystemPart` / `Apparatus` |

UI-Texte auf Deutsch (de-CH, «ss» statt «ß»).

## Code-Konventionen (TypeScript)

- `strict` an, kein `any`, keine Non-Null-Assertions ohne Begründung.
- Feste Wertemengen (Rollen, Status, Objekttypen, Phasen) als `as const`-Union mit exhaustiven `switch`: eine neue Variante muss überall einen Compile-Fehler auslösen, wo sie zu behandeln ist. Gespeichert und gefiltert wird als String.
- Erwartbare Fehler als Discriminated-Union-Resultat (`{ ok: true, value } | { ok: false, error }`), nicht als geworfene Exceptions.
- Komposition statt Vererbung; kein `extends` für Fachobjekte.
- Fachlogik (Namensbildung, Prüfregeln, Nummernvorschläge) in reinen, getesteten Funktionen, getrennt von React-Komponenten.
- Pragmatisch bleiben: keine Abstraktion ohne zweiten Anwendungsfall.
- Tests nutzen das Referenzprojekt 228 1111 00 als Testdaten (Pflichtenheft, Kapitel 8).

## Design System (verbindlich)

Alle Oberflächen verwenden das **InfraLink Design System**, damit die App einheitlich aussieht wie der Prototyp.

- Artefakt mit Live-Vorschauen: <https://claude.ai/artifact/Qzcse3RZzKFwNVmUAZdLeN>
- Kopie im Repo: [`docs/design-system/`](docs/design-system/README.md). Lies zuerst dessen `README.md`.

Regeln:

- **Farben, Abstände, Radien, Schriften nur als Tokens** (`var(--bg-panel)`, `var(--space-4)`, `var(--radius-md)`, `var(--font-mono)`) aus `docs/design-system/tokens.css`. Keine Hex-Werte, keine eigenen Pixelwerte für Abstände im Komponentencode.
- **Vorhandene Komponenten verwenden** statt neue zu erfinden: `Button`, `IconButton`, `SearchInput`, `Field`, `InlineInput`, `Toggle`, `Chip`, `TypeBadge`, `Flag`, `Tag`, `TypeRail`, `MetaBar`, `TreeNode`, `Breadcrumb`, `PanelHeader`, `FieldDeviceRow`, `ObjectTable`, `TemplateCard`, `Dialog`, `Toast`, `EmptyState`, `Icon`.
- In der App werden sie als React-Komponenten in TypeScript umgesetzt, mit **denselben Namen, Props** (`docs/design-system/components.d.ts`) und **denselben Klassen** (Präfix `il-`, `docs/design-system/components.css`). `reference-bundle.js` dient nur zum Nachschlagen.
- Fehlt eine Komponente: zuerst im Design System ergänzen (Artefakt, dann Repo-Kopie), danach in der App.
- Theme folgt der Systemeinstellung (`color-scheme: light dark`, Farben über `light-dark()`). Die Wahl «System / Hell / Dunkel» im Benutzermenü steht in `<meta name="color-scheme">` und in `localStorage` (Modern Web Guidance «dark-mode-toggle», geklärt am 8.12.2026). Kein `data-theme`.
- Layout wie im Prototyp: Header 48px, Explorer links 288px, Hauptspalte, Katalog rechts 360px; Feldgeräte als flache Zeilen mit aufklappbarer Objekttabelle, keine Karten in Karten.

## UI-Arbeit

- **Skill `modern-web-guidance` zuerst** bei jeder Arbeit an HTML, CSS oder clientseitigem JavaScript (Dialoge, Popover, Tabellen, Formulare, Validierung, Barrierefreiheit, Performance). Die Guidance hat Vorrang vor eigenen Gewohnheiten; bei Widerspruch gilt die Guidance.
- **Baseline-Ziel dieses Projekts: Baseline Widely available.**
- Native Plattformfunktionen vor Bibliotheken (`<dialog>`, Popover API, Container Queries, `:has()`).
- Progressive Disclosure: beim Anlegen nur anzeigen, was die vorherige Auswahl erlaubt.
- Inline-Bearbeitung in Listen mit Entwurfsstand, markierten Änderungen und «Alle speichern» (FA-554). Kein Speichern pro Feld.
- Sperre ohne eigenen Knopf: Fokus in ein Feld eines Feldgeräts sperrt es samt Objekten, Heartbeat nur bei Aktivität, Freigabe beim Verlassen oder nach 2 Minuten. Gesperrte Geräte anderer lesend mit «wird bearbeitet von …» (FA-706).
- Live-Ereignisse aktualisieren den Cache ohne Neuladen; trifft eines ein Feld im eigenen Entwurf, als Konflikt markieren statt überschreiben (FA-707, FA-708).
- Grosse Tabellen seitenweise bzw. virtualisiert laden (NFA-102: 20'000 Objekte unter 1 s).
- Barrierefreiheit nach WCAG 2.1 AA; Tabellen per Tastatur bedienbar.
- Bestehende Komponenten wiederverwenden, neue wiederverwendbar bauen.

## Agent-Skills

Skills liegen in `.agents/skills/` (Codex, Gemini CLI, Copilot) und als Kopie in `.claude/skills/` (Claude Code); Versionen in `skills-lock.json`. Installiert mit `vp dlx skills@1.10.1 add <quelle> -s <skill> -a claude-code codex --copy -y`, aktualisiert mit `vp dlx skills@1.10.1 update`.

| Skill | Quelle | Wann laden |
| --- | --- | --- |
| `modern-web-guidance` | GoogleChrome/modern-web-guidance | jede Arbeit an HTML, CSS, clientseitigem JS (siehe UI-Arbeit) |
| `vercel-react-best-practices`, `vercel-composition-patterns` | vercel-labs/agent-skills | React-Komponenten und -Performance |
| `nestjs`, `nestjs-feature`, `nestjs-data`, `nestjs-testing`, `nestjs-production` | nestjs/agent-skills | Arbeit in `apps/api` |
| `grill-with-docs`, `domain-modeling` | mattpocock/skills | Pläne und Fachbegriffe schärfen, ADRs |
| `tdd`, `diagnosing-bugs` | mattpocock/skills | neue Fachlogik test-first; schwierige Fehler |
| `code-review`, `improve-codebase-architecture` | mattpocock/skills | Review vor dem Merge; Architekturpflege |

Vorrang bei Widersprüchen: **AGENTS.md und ADRs vor Skills.** Konkret:

- NestJS-Skills empfehlen Exceptions in Services. Hier liefern Services `Result`; erst der Controller übersetzt in HTTP-Fehler (ADR 0002).
- Anmeldung läuft über Better Auth (ADR 0001), nicht über `@nestjs/authentication`. Der Skill `nestjs-auth` ist deshalb bewusst nicht installiert.
- Bewusst nicht installiert:
  - Superpowers: überschneidet sich mit den Matt-Pocock-Skills; ein primärer Workflow.
  - TanStack Intent und Drizzle-Skills: erst sinnvoll, wenn die Pakete im Projekt sind (M2 und M4). Dann `vp dlx @tanstack/intent list` prüfen. drizzle-kit 0.31 hat keine Skills.

## MCP-Server

Projektkonfiguration für Claude Code in `.mcp.json`, Versionen gepinnt. Keine Zugangsdaten einchecken.

- **context7** (`@upstash/context7-mcp`): aktuelle Bibliotheksdoku. Ohne Schlüssel ist das kostenlose Kontingent schnell aufgebraucht. Einen kostenlosen Schlüssel als Umgebungsvariable `CONTEXT7_API_KEY` setzen, nie in Dateien.
- **playwright** (`@playwright/mcp`, headless, isolierte Sitzung): UI im Browser prüfen und Screenshots für Reviews.
- Für Codex oder Gemini dieselben Server in der jeweiligen Benutzerkonfiguration eintragen.
- PostgreSQL- oder Drizzle-MCP erst mit einer Entwicklungsdatenbank (M2), nur lesend und nie gegen Produktion.

## Quality Gates

CI (`.github/workflows/ci.yml`) und `vp run ready` prüfen:

- Format, Lint und Typen (`vp check`)
- Tests (`vp test`): Vitest pro Paket, React Testing Library mit jsdom in `apps/web`, Supertest in `apps/api`
- Architekturgrenzen mit dependency-cruiser (`.dependency-cruiser.cjs`): keine Zyklen, `packages/*` nie zu `apps/*`, `apps/web` und `apps/api` importieren einander nicht, `packages/domain` ohne React, NestJS, Drizzle und Node-APIs, jeder Import im `package.json`. dependency-cruiser erhält privat TypeScript 6 (`packageExtensions` in `pnpm-workspace.yaml`), bis TypeScript 7.1 stabil ist.
- Knip: ungenutzte Exporte, Dateien und Abhängigkeiten
- Gitleaks (Secrets im Git-Verlauf) und Semgrep CE (`p/typescript`, `p/nodejs`, `p/secrets`) im CI-Job `security`

Regeln nie abschalten oder Tests löschen, um grün zu werden. Fehler, die schon vorher bestanden, getrennt melden.

## Arbeitsweise

- Vor UI-Änderungen, die gemergt werden sollen, Screenshots zeigen.
- Keine Secrets, Kundendaten oder Original-Excel-Dateien der FZAG committen; Testdaten anonymisiert bzw. nur das freigegebene Referenzprojekt.
- Änderungen am Fachmodell zuerst im Pflichtenheft nachführen, dann im Code.
