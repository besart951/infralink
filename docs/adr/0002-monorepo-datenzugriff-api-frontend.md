# ADR 0002 – Monorepo, Datenzugriff, API und Frontend-Bibliotheken

- Status: angenommen
- Datum: 2026-12-08
- Baut auf: [ADR 0001](0001-backend-datenbank-auth-hosting.md)
- Anforderungen: FA-554, FA-707, NFA-102, Kapitel 7.4, 7.6

## Kontext

ADR 0001 hat Backend (NestJS), Datenbank (PostgreSQL), Anmeldung, Hosting und Echtzeit festgelegt. Offen blieben ORM, Aufbau des Repositorys, Aufbewahrung der Outbox sowie die Bibliotheken für API, Datenschicht, Routing, Tabellen und Datenbanktests.

## Entscheid

### 1. Ein Monorepo

```
apps/
  web/          React-Frontend
  api/          NestJS-Backend
packages/
  domain/       Fachlogik: Namensschema, Prüfregeln PR-01 bis PR-21, Nummernvorschläge
  api-client/   aus der OpenAPI-Beschreibung generierter TypeScript-Client
docs/
```

- pnpm-Workspaces; Installation, Checks, Tests und Builds laufen über `vp`.
- `packages/domain` hat keine Abhängigkeit zu React, NestJS oder Drizzle: nur reine Funktionen und Typen. Frontend und Backend importieren dasselbe Paket.
- Abhängigkeiten zeigen nur in eine Richtung: `apps/*` → `packages/*`, nie umgekehrt; `domain` hängt von keinem anderen Paket ab.

### 2. Datenzugriff: Drizzle

- Schema und Migrationen mit Drizzle (drizzle-kit), versioniert im Repo, automatisch beim Deploy.
- Pro Aggregat eine Repository-Klasse in NestJS (z. B. `FieldDeviceRepository`), die Drizzle kapselt. Services sprechen nur mit Repositories, nie direkt mit Drizzle.
- Jede Anfrage läuft in einer Transaktion, die zuerst die Mandanten-ID für Row Level Security setzt (`set_config('app.tenant_id', …, true)`).
- Massenoperationen (Import, Vorlagen-Update, Umbenennen) als Bulk-SQL, nicht Zeile für Zeile.

### 3. API: REST mit OpenAPI

- REST-Endpunkte in NestJS mit Validierung der Eingaben; die OpenAPI-Beschreibung wird aus dem Code erzeugt und ist die dokumentierte Schnittstelle nach Kapitel 7.6.
- Eingaben werden mit Zod 4 über Standard Schema validiert (`@Body({ schema })`, globale `StandardSchemaValidationPipe` von NestJS); `@nestjs/swagger` übernimmt die Schemas in die OpenAPI-Beschreibung.
- `packages/api-client` wird aus der OpenAPI-Beschreibung generiert: Typen mit `openapi-typescript`, Aufrufe mit `openapi-fetch` (wenige KB, keine generierten Hooks). TanStack-Query-Hooks schreibt das Frontend selbst mit diesem Client. Das Frontend nutzt nur diesen Client.
- Aktualität: Ein Test in `apps/api` vergleicht die Endpunkte mit `packages/api-client/openapi.json`, ein Test im Client prüft, dass `src/schema.ts` aus genau dieser Datei generiert ist.
- Fachliche Fehler kommen als einheitliche Fehlerobjekte mit Code (z. B. `PR-01`) zurück, passend zu den Discriminated-Union-Resultaten im Code.
- Die Echtzeit-Nachrichten über WebSocket haben eigene, ebenfalls gemeinsam typisierte Nachrichtentypen.

### 4. Outbox: 7 Tage

Live-Ereignisse in `domain_event` bleiben 7 Tage. Ein täglicher Job löscht ältere. Wer länger getrennt war, lädt die Ansicht neu. Das Audit-Log (FA-704) ist getrennt und bleibt erhalten.

### 5. Frontend-Bibliotheken

| Zweck | Wahl | Begründung |
| --- | --- | --- |
| Serverdaten und Cache | TanStack Query | Live-Ereignisse patchen den Cache direkt oder invalidieren gezielt (FA-707) |
| Entwürfe | lokaler State pro Ansicht, getrennt vom Query-Cache | «Alle speichern» und Konfliktanzeige (FA-554, FA-708) |
| Routing | TanStack Router | typsichere Pfade und Suchparameter, Filter in der URL |
| Grosse Tabellen | TanStack Table + TanStack Virtual | headless: Logik und Virtualisierung von der Bibliothek, Markup und Klassen aus dem Design System (NFA-102) |

Die UI-Komponenten bleiben die des InfraLink Design Systems; die Bibliotheken liefern nur Logik.

### 6. Datenbanktests: Testcontainers

Integrationstests des Backends laufen gegen ein echtes PostgreSQL in Docker (Testcontainers), lokal und in der CI gleich. Nur so lassen sich Row Level Security, Sperren, Outbox und `LISTEN/NOTIFY` prüfen. Reine Fachlogik in `packages/domain` wird ohne Datenbank mit Vitest getestet.

## Folgen

- Eine Quelle für Typen und Regeln: ändert sich eine Prüfregel, gilt sie sofort in Frontend und Backend.
- Der generierte API-Client muss nach Änderungen am Backend neu erzeugt werden; die CI prüft, dass er aktuell ist.
- NestJS braucht Decorator-Metadaten (`experimentalDecorators`, `emitDecoratorMetadata`). Der Oxc-Transformer von Vite+ kann sie erzeugen (`decorator.legacy`, `decorator.emitDecoratorMetadata`); NestJS selbst testet laut Roadmap zu Version 12 mit Vitest und Oxc. Beim Aufsetzen prüfen, sonst Fallback auf ein SWC-Plugin.
- Testcontainers setzt Docker auf Entwicklerrechnern und in der CI voraus.
