# InfraLink

Mandantenfähige Webanwendung für die GA-Objektliste (Gebäudeautomation, BACnet). Ziel ist die Ablösung der Excel-Datei «Beilage B5 GA-Masterobjektliste FZAG».

- Anforderungen: [`docs/pflichtenheft.md`](docs/pflichtenheft.md)
- [Pilotprotokoll und Entscheid zur Excel-Ablösung](docs/pilotprotokoll.md)
- Architektur: [`docs/adr/`](docs/adr/)
- [GMS-Abnahme und Prüffall für Controller AAA](docs/gms-abnahme.md)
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
# Nur beim ersten Start einer leeren Instanz. Gewünschtes Ziel unabhängig von .env prüfen.
vp run --filter @infralink/api db:migrate -- --target 127.0.0.1:5432/infralink --from empty
vp run dev                 # Frontend und Backend
vp run ready               # Format, Lint, Typen, Tests und Build wie in der CI
```

### Entwicklungsdaten

Der Seed legt den Mandanten «Flughafen Zürich AG» mit einem Admin an. Für die Mastervorlage, die optionale
Anlagedatenbank und die fertige B5-Objektliste nutzt er dieselben Endpunkte wie die Oberfläche. Er veröffentlicht
die Vorlage, legt ein Projekt an und erstellt den Prüfbericht. Die Dateien bleiben ausserhalb des Repositorys.

```sh
vp run --filter @infralink/api seed -- --master "<Pfad>/Beilage B5 GA-Masterobjektliste FZAG - V2.2.3.xlsm" \
  --b5 "<Pfad>/Beispiel_fertige_Objekliste.xlsm" --plants "<Pfad>/Anlagedatenbank.xlsm"
```

Bei abweichenden Objektnamen lässt der Seed die betroffenen Feldgeräte aus. Die Zuordnung kann anschliessend im B5-Import geprüft werden. Für isolierte Entwicklungsdaten übernimmt der zusätzliche Schalter `--accept-name-changes` die in der Vorschau ermittelten Zielnamen. Der T-03-Test verwendet diese Auswahl nur in seiner eigenen Testdatenbank, um jede Umbenennung im Vergleich nachzuweisen.

Mit `--email` lässt sich das Admin-Konto vorgeben. Fehlt die Option, verwendet der Seed das konfigurierte lokale Entwicklungskonto. Ohne Entwicklungskonto gilt `admin@example.ch`. Wer lokal ohne SMTP einen Magic Link über das Formular anfordert, findet ihn im API-Log.

Für die optionale automatische Anmeldung (FA-103) in der lokalen `.env` die Werte `NODE_ENV=development` und `DEV_AUTO_LOGIN_EMAIL` für ein eingeladenes Testkonto setzen. In `apps/web/.env.development.local` zusätzlich `VITE_DEV_AUTO_LOGIN=1` setzen und die Entwicklung neu starten. Für `BETTER_AUTH_URL` und `WEB_ORIGIN` sind lokale Adressen nötig, etwa `http://localhost:3000` und `http://localhost:5173`. Die E-Mail-Adresse gehört nur in die lokale API-Konfiguration.

Mit beiden Einstellungen startet die automatische Anmeldung unter <http://localhost:5173> beim Aufruf eines geschützten Bereichs. Ist sie ausgeschaltet oder schlägt sie fehl, öffnet sich das Anmeldeformular. Eingeladene Personen können einen Magic Link anfordern oder sich bei eingerichteter Entra ID mit Microsoft anmelden. Die [Anmeldeseite](http://localhost:5173/anmelden) startet selbst keinen automatischen Versuch.

Für einen bestehenden Stand [Datenbank sichern, Rücksicherung prüfen und mit Nachweis migrieren](docs/betrieb.md#lokale-migration-92-t-31). `docker compose down -v` löscht das lokale Datenbankvolume und ist nur für einen vollständigen Neustart mit leeren Entwicklungsdaten gedacht.

### B5-Rückvergleich (T-03)

Die [Auswertung der 362 Befunde](docs/b5-restvergleich.md) erläutert die separate Referenzausgabe und die Prüfung beider Browserdownloads.

Der normale Testlauf prüft den Vergleich mit synthetischen Daten. Für die lokale Abnahme von 228 1111 00 startet der folgende Test eine eigene PostgreSQL-Testinstanz mit Docker. Er veröffentlicht die Mastervorlage, importiert die B5-Datei und lädt den unveränderten Stand über den Exportauftrag als XLSX herunter. Die Anlagedatenbank ist optional.

In einer eigenen PowerShell-Sitzung im Repository ausführen und die Pfade anpassen. Originale und Bericht ausserhalb des Repositorys aufbewahren. Der Bericht enthält Zellwerte und darf nicht in öffentliche Logs oder Issues gelangen.

```powershell
$env:T03_MASTER = 'C:\Daten\Master.xlsm'
$env:T03_INPUT = 'C:\Daten\Objektliste.xlsm'
$env:T03_PLANTS = 'C:\Daten\Anlagedatenbank.xlsm'
$env:T03_REPORT = Join-Path $env:TEMP ("T03-" + [guid]::NewGuid() + ".json")
vp test b5-comparison.test.ts
```

Optional vor dem Lauf `$env:T03_XLSX = [IO.Path]::ChangeExtension($env:T03_REPORT, ".xlsx")` setzen. Der Test legt dann genau den geprüften Export für die lokale Excel-Prüfung ab. Nur einen neuen absoluten Pfad ausserhalb des Repositorys verwenden. Die Datei enthält Projektdaten und darf wie der Bericht nicht veröffentlicht werden.

Unter `appendices` stehen die verwendeten Meldeklassen (E und NC-Adresse), Anlageteile (N) und Apparate (O) beider Stände mit fehlenden, mehrdeutigen oder geänderten Bezeichnungen. `b4.rangeChanges` vergleicht die für die Geräte der Referenz passenden Bereiche in Original, Master und Export. Siehe [Abnahmelauf zu #127](docs/b5-restvergleich.md#beilagen-und-excel-prüfung-zu-127).

Unter `b2` prüft der Bericht jede Objektzeile gegen das eigene B2-Blatt. `original.invalid` und `exported.invalid` listen unpassende oder fehlende Nummern auf. `changes` löst geänderte Nummern auf beiden Seiten auf und vergleicht die Reihenfolge. Die [Entscheidungsgrundlage zu D und AO](docs/b2-abgleich.md) beschreibt die verbleibenden Unterschiede.

Unter `counters` stehen die Zähler und Befunde je Blatt für Original und Export. `categories` ordnet jeder Kategorie die nullbasierten Indizes in `differences` zu. Der [Restvergleich und die Herkunftsnachweise](docs/b5-restvergleich.md) erklären die Auswertung.

Der Bericht enthält unter `b4` den lokalen [Abgleich für T-02 und T-03](docs/b4-abgleich.md) mit beiden Hierarchien. Die Katalogversion des Tests muss mit der Vorschau übereinstimmen. Ohne die eingebettete Hierarchie bleibt `b4` leer und die T-02-Prüfung schlägt fehl.

Beide Exportarten werden geprüft. Mit `$env:T03_REFERENCE = '1'` vor dem Aufruf betreffen die Detaildaten und die optionale XLSX-Datei die Referenzausgabe. Sonst betreffen sie den Arbeitsstand. `previewB4` trennt unbekannte Quellzeilen und Geräte vom fehlenden Anlagecode. `reference.raw` zählt die direkten Unterschiede, `reference.verifiedRows` die vollständig belegten Quellzeilen und `reference.unresolved` enthält die Indizes der unbelegten Unterschiede der Referenzausgabe.

Der Bericht wird vor den Abnahmeprüfungen geschrieben. Ein vorhandener Bericht wird nicht überschrieben. Der Test schlägt unter anderem bei fehlenden Nachweisen, abweichenden Zellwerten in der Referenz oder falschen Objektzahlen fehl. Erwartet sind AAA 663, BAA 820 und CAA 407. Unter `structure.inventory` und `structure.inventoryAfterRepeat` stehen Schrank, Anlagenherkunft und Bestände je SPS nach dem Erstimport und nach der Wiederholung (T-38). Ohne die Umgebungsvariablen laufen nur die synthetischen Fälle.

Verglichen werden gespeicherte Werte der Controller-Blätter B–BG, einschliesslich Feldgeräten und Kopfzeilen. Formeln werden nicht neu berechnet. IP-Adressen in C8–C10 und Excel-Rundungsfehler bei Datumswerten (999 ms unmittelbar vor einer vollen Sekunde) werden vereinheitlicht, Optional-Kopfzeilen ausgelassen. Die Zuordnung erfolgt je Blatt über den Namen, bei wiederholten Einträgen nach Vorkommen. Anlagenköpfe werden über die Anlagennummer zugeordnet. Der Bericht unterscheidet Wertänderungen, fehlende und neue Zeilen, doppelte Namen und fehlende oder zusätzliche Blätter. Eine Umbenennung erscheint als fehlender und neuer Name. Mehrere Befunde können dieselbe Zeile betreffen. Bei Textwerten markiert `edgeWhitespace: true` Unterschiede ausschliesslich am Rand. Sie zählen weiterhin als Abweichung. Bei einer gekürzten Description in C ist auch die Zeichenzahl in T separat zu prüfen.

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

[Lokale Betriebsprobe, Sicherung, Überwachung, Update und Rückfall](docs/betrieb.md) · [ADR 0009](docs/adr/0009-betriebspruefungen.md)

Infomaniak-VPS mit Docker Compose (ADR 0001 Abschnitt 4). Nur für eine leere Erstinstallation die ganze Umgebung starten. Bestehende Installationen über die geschützte Aktualisierung betreiben.

```sh
cp .env.production.example .env.production   # Werte setzen; nie committen
docker compose -f compose.prod.yaml --env-file .env.production up -d --build
```

| Dienst        | Aufgabe                                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `db`          | PostgreSQL, nur im internen Netz; `deploy/postgres-init` legt beim ersten Start die Eigentümerrolle `infralink` an      |
| `migrate`     | Migrationen mit der Eigentümerrolle, setzt die Passwörter von `infralink_app` und `infralink_maintenance`, endet danach |
| `api`         | NestJS als `infralink_app` (ohne BYPASSRLS), Prozess `/health`, Bereitschaft `/ready`                                   |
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
- **SMTP ist Pflicht:** ohne `SMTP_HOST` startet die API in Produktion nicht, damit Anmeldelinks nie im Log stehen. Produktions-URLs müssen reine HTTPS-Origins ohne abschliessenden Schrägstrich sein. Für lokale Tests des Produktions-Images einen isolierten SMTP-Dienst einsetzen.
- **Update** über den geschützten Workflow nach [Betriebsanleitung](docs/betrieb.md). Vor der Migration werden Sicherung und Wiederherstellung geprüft. Destruktive Änderungen benötigen eine gesonderte Freigabe.
- Die API-Adresse steht im Bundle der Web-App: nach einem Wechsel von `API_DOMAIN` das Web-Image neu bauen.
