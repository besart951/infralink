# InfraLink

Mandantenfähige Webanwendung für die GA-Objektliste (Gebäudeautomation, BACnet). Ersetzt die Excel-Datei «Beilage B5 GA-Masterobjektliste FZAG».

- Anforderungen: [`docs/pflichtenheft.md`](docs/pflichtenheft.md)
- Architektur: [`docs/adr/`](docs/adr/)
- Regeln für Coding-Agents: [`AGENTS.md`](AGENTS.md)

## Aufbau

| Pfad              | Inhalt                                                                 |
| ----------------- | ---------------------------------------------------------------------- |
| `apps/web`        | React-Frontend                                                         |
| `apps/api`        | NestJS-Backend                                                         |
| `packages/domain` | Fachlogik (Namensschema, Prüfregeln), von Frontend und Backend genutzt |

## Entwicklung

Voraussetzungen: [Vite+](https://viteplus.dev) (`vp`), Docker.

```sh
vp install                 # Abhängigkeiten
cp .env.example .env       # Werte setzen, v. a. POSTGRES_PASSWORD
docker compose up -d       # PostgreSQL
vp run --filter @infralink/api db:migrate   # Migrationen als Eigentümer
# einmalig: Passwort der Anwendungsrolle setzen (Row Level Security greift nur für sie)
docker compose exec db psql -U infralink -c "alter role infralink_app login password 'APP_PASSWORT'"
vp run dev                 # Frontend und Backend
vp run ready               # Format, Lint, Typen, Tests und Build wie in der CI
```

Datenbankrollen:

| Rolle                        | Zweck                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Eigentümer (`POSTGRES_USER`) | Migrationen; Mandanten anlegen                                                                                                         |
| `infralink_app`              | Anwendung; ohne BYPASSRLS, sieht nur den Mandanten der Transaktion                                                                     |
| `infralink_maintenance`      | Outbox aufräumen mit `select prune_domain_events()` (7 Tage), Mandant löschen mit `select delete_tenant('<id>')`; das Audit-Log bleibt |

Fremdschlüssel verweisen immer zusammen mit `tenant_id`, damit kein Mandant auf Daten eines anderen zeigen kann.
Migrationen laufen immer mit derselben Eigentümerrolle (`MIGRATION_DATABASE_URL`), sonst fehlen der Anwendung die
Rechte auf neuen Tabellen. Nie `drizzle-kit push` verwenden: Rollen, Policies und Trigger stehen in eigenen
SQL-Migrationen. Im Betrieb soll die Eigentümerrolle kein Superuser sein (Deployment, M11).
