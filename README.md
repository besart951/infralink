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
vp run dev                 # Frontend und Backend
vp run ready               # Format, Lint, Typen, Tests und Build wie in der CI
```
