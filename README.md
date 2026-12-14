# InfraLink

Mandantenfähige Webanwendung für die GA-Objektliste (Gebäudeautomation, BACnet). Ziel ist die Ablösung der Excel-Datei «Beilage B5 GA-Masterobjektliste FZAG».

- Anforderungen: [`docs/pflichtenheft.md`](docs/pflichtenheft.md)
- [Pilotprotokoll und Entscheid zur Excel-Ablösung](docs/pilotprotokoll.md)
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
vp run --filter @infralink/api db:migrate   # Migrationen als Eigentümer, setzt das Passwort von infralink_app
vp run dev                 # Frontend und Backend
vp run ready               # Format, Lint, Typen, Tests und Build wie in der CI
```

### Entwicklungsdaten

Mandant «Flughafen Zürich AG» mit dem Admin `admin@example.ch`, dazu die Excel-Dateien über dieselben Endpunkte
wie in der Oberfläche: Mastervorlage (veröffentlicht), Anlagedatenbank (optional), ein Projekt und die fertige
B5-Objektliste mit Prüfbericht. Die Dateien bleiben ausserhalb des Repositorys.

```sh
vp run --filter @infralink/api seed -- --master "<Pfad>/Beilage B5 GA-Masterobjektliste FZAG - V2.2.3.xlsm" \
  --b5 "<Pfad>/Beispiel_fertige_Objekliste.xlsm" --plants "<Pfad>/Anlagedatenbank.xlsm"
```

Danach unter <http://localhost:5173> mit `admin@example.ch` anmelden; ohne SMTP steht der Anmeldelink im Log der
API. Neu beginnen: `docker compose down -v`, `docker compose up -d`, migrieren, Seed erneut.

Datenbankrollen:

| Rolle                        | Zweck                                                                                                                                  |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Eigentümer (`POSTGRES_USER`) | Migrationen; Mandanten anlegen                                                                                                         |
| `infralink_app`              | Anwendung; ohne BYPASSRLS, sieht nur den Mandanten der Transaktion                                                                     |
| `infralink_maintenance`      | Outbox aufräumen mit `select prune_domain_events()` (7 Tage), Mandant löschen mit `select delete_tenant('<id>')`; das Audit-Log bleibt |

Fremdschlüssel verweisen immer zusammen mit `tenant_id`, damit kein Mandant auf Daten eines anderen zeigen kann.
Migrationen laufen immer mit derselben Eigentümerrolle (`MIGRATION_DATABASE_URL`), sonst fehlen der Anwendung die
Rechte auf neuen Tabellen. Nie `drizzle-kit push` verwenden: Rollen, Policies und Trigger stehen in eigenen
SQL-Migrationen. In Produktion ist die Eigentümerrolle `infralink` kein Superuser (nur `CREATEROLE`, siehe unten).

## Produktion

Infomaniak-VPS mit Docker Compose (ADR 0001 Abschnitt 4). Ein Befehl startet die ganze Umgebung:

```sh
cp .env.production.example .env.production   # Werte setzen; nie committen
docker compose -f compose.prod.yaml --env-file .env.production up -d --build
```

| Dienst        | Aufgabe                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `db`          | PostgreSQL, nur im internen Netz; `deploy/postgres-init` legt beim ersten Start die Eigentümerrolle `infralink` an      |
| `migrate`     | Migrationen mit der Eigentümerrolle, setzt die Passwörter von `infralink_app` und `infralink_maintenance`, endet danach |
| `api`         | NestJS als `infralink_app` (ohne BYPASSRLS), Gesundheitsprüfung `/health`                                               |
| `maintenance` | räumt täglich die Outbox der Live-Ereignisse auf (7 Tage)                                                               |
| `web`         | Caddy: gebaute Web-App, Reverse Proxy zur API (inkl. WebSocket), TLS von Let's Encrypt                                  |

- **Zwei Adressen derselben Website:** Web-App und API unter derselben registrierbaren Domain, z. B. `infralink.example.ch` und `api.infralink.example.ch`. Sonst sendet der Browser das Sitzungs-Cookie nicht an die API. Beide brauchen einen DNS-Eintrag auf den VPS; Ports 80 und 443 offen.
- **Erster Mandant** (einmalig, danach lädt der Mandanten-Admin alle weiteren Personen in der Anwendung ein):

  ```sh
  docker compose -f compose.prod.yaml --env-file .env.production run --rm migrate \
    node dist/tenant-cli.mjs --tenant "Flughafen Zürich AG" --company "FZAG MTE" \
    --email vorname.name@zrh.ch --name "Vorname Name"
  ```

- **Passwörter** mit `openssl rand -hex 32` erzeugen: sie stehen in Verbindungs-URLs, wo `/`, `+`, `#` oder `?` stören.
- **Rollen:** `postgres` (Superuser) dient nur der Initialisierung des leeren Volumes. Migrationen und `tenant-cli` laufen als `infralink`: Eigentümerin von Datenbank und Schema, `CREATEROLE` für die beiden Anwendungsrollen, sonst ohne besondere Rechte.
- **SMTP ist Pflicht:** ohne `SMTP_HOST` startet die API in Produktion nicht, damit Anmeldelinks nie im Log stehen. `MAIL_LOG=1` nur für einen lokalen Test.
- **Update:** `git pull`, dann derselbe `up -d --build`; `migrate` läuft vor der API. Migrationen sind additiv; destruktive nur nach Freigabe (AGENTS.md).
- Die API-Adresse steht im Bundle der Web-App: nach einem Wechsel von `API_DOMAIN` das Web-Image neu bauen.
