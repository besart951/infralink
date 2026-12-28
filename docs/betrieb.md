# Betrieb und Wiederanlauf

Kapitel 7.2 und 7.5 · #92, #93, #94, #96 · [ADR 0009](adr/0009-betriebspruefungen.md)

**Freigabestand vom 20.12.2026** · Ausschliesslich lokale Probe mit synthetischen Daten. Ein Merge löst keine Bereitstellung aus. Der Workflow für den Betrieb bleibt ausgeschaltet. Die folgenden Betriebsschritte beschreiben die spätere Einrichtung durch die Verantwortlichen.

## Reproduzierbare Probe

Im Repository mit Docker Compose, Bash und OpenSSL ausführen. Der Test verwendet eigene Projektnamen, Schlüssel, Volumes, ein internes Netz und Mailpit. Der Aufruf veröffentlicht keine Ports. Der verwendete Adressbereich lässt sich mit `PROBE_SUBNET` ändern.

```sh
docker build -f apps/api/Dockerfile -t infralink-api:probe .
docker build -f apps/web/Dockerfile --build-arg VITE_API_URL=https://api.ilqa.localhost -t infralink-web:probe .
docker build -f deploy/backup.Dockerfile -t infralink-backup:probe .
bash deploy/probe.sh probe
```

Der CI-Job `operations` führt denselben Ablauf aus. Die lokale Probe vom 20.12.2026 ergab folgende Ergebnisse.

| Prüfung | Beobachtung | Grenze |
| --- | --- | --- |
| Migration und Update | Die wiederholte Migration erhielt den synthetischen Mandanten. Montag 07 Uhr und Freitag 18 Uhr waren gesperrt. | Kein Eingriff auf dem VPS. |
| Verschlüsselung | Das Repository wies ein falsches Passwort ab. Ein absichtlich fehlerhafter Dump meldete einen Fehler. | Lokales Testvolume. Kein Schweizer Speicherzugang benutzt. |
| Wiederherstellung | Zwei Wiederherstellungen in frischen Clustern dauerten 2 und 3 Sekunden. Geprüft wurden Testmandant, Migrationsfolge, Tabellen, Spalten, Eigentümer, RLS und separate Anmeldungen für Anwendung und Wartung. Eine absichtlich fehlende Referenztabelle stoppte die Abnahme. | Kleine Testdaten. Die acht Stunden bis zur Rückkehr des echten Dienstes müssen separat nachgewiesen werden. |
| Erreichbarkeit | Web und API über HTTPS. Zwei Messungen bei gestoppter API lösten einen Alarm aus. Nach dem Start folgte eine Entwarnung. Bei einer zusätzlichen SMTP-Störung wurden beide Meldungen nachgeliefert und beim nächsten Lauf nicht wiederholt. | Lokaler SMTP-Empfänger mit STARTTLS. Kein Monatsnachweis. |
| Sicherheit | T-10, Datenbankrollen, Rechte, Einladungen, Sitzungsablauf und API-Fehlerprotokoll automatisiert geprüft. Die Anwendung startet im Produktionsmodus nur mit SMTP und HTTPS-Origins. | Vor Inbetriebnahme Schweizer Standort, verschlüsselte Volumes, Datenschutz, Zugriff auf Logs und Wiederanlauf mit dem Betrieb abnehmen. |

## Sicherung auf getrennten Speicher (#93)

Der Betrieb richtet ein separates Schweizer [Infomaniak-Objektspeicherprojekt](https://docs.infomaniak.cloud/object_storage/) mit HTTPS und eigener Zugriffsregel ein. Zugang auf das Sicherungsziel beschränken, Aufbewahrung und Schutz vor Löschen dort festlegen. Die beiden Umgebungsdateien `/srv/infralink/.env.production` und `/srv/infralink/.env.backup` nur für das Betriebskonto lesbar halten. Vorlagen sind [.env.production.example](../.env.production.example) und [.env.backup.example](../deploy/.env.backup.example). Für [restic](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) lautet die Form `s3:https://HOST/BUCKET/PREFIX`. Das separate Repository-Passwort, die Anwendungsgeheimnisse und den freigegebenen Softwarestand unabhängig vom VPS im freigegebenen Schweizer Tresor sichern. Der Dump enthält alle Mandanten.

Aus einem Release-Verzeichnis `/srv/infralink/releases/<40-stellige Commit-SHA>` im bestehenden Compose-Projekt `infralink` arbeiten. Bei der Ersteinrichtung das Sicherungs-Image mit der SHA als Tag bauen und das leere Repository genau einmal initialisieren. Das Anwendungssystem muss gemäss [README](../README.md#produktion) eingerichtet sein.

```sh
docker build -f deploy/backup.Dockerfile -t "infralink-backup:$(basename "$PWD")" .
bash deploy/operate.sh init
bash deploy/operate.sh save
bash deploy/operate.sh verify
```

Der [Dump](https://www.postgresql.org/docs/18/app-pgdump.html) läuft über die Eigentümerrolle. [restic startet den Befehl selbst](https://restic.readthedocs.io/en/stable/040_backup.html) und schreibt den Datenstrom verschlüsselt weg. Die Probe liest den letzten Snapshot innerhalb von 24 Stunden und stellt ihn in einem leeren, nur über lokalen Socket erreichbaren Cluster im Arbeitsspeicher wieder her. Für den vollständigen Datenbestand und die Indexerstellung genügend RAM bereitstellen. Die Probe vergleicht die Tabellen und Spalten mit dem Drizzle-Snapshot des tatsächlich gesicherten Migrationsstands. So kann das neue Image vor dem Update auch den Vorgänger prüfen. Die Probe endet bei unvollständigem Schema, abweichenden Eigentümern, lesbaren Mandantendaten ohne Kontext oder acht Stunden Laufzeit mit einem Fehler.

Die drei Dateien `deploy/infralink-backup@*` unter `/etc/systemd/system` installieren und `/srv/infralink/current` auf den freigegebenen Release zeigen lassen. Der Benutzer `infralink` braucht Docker-Zugriff. Er ist entsprechend privilegiert zu behandeln. Den Dienststatus, den letzten erfolgreichen Snapshot und die Timer beim Betrieb überwachen. Bereits den ersten Fehler eskalieren und innerhalb der 24-Stunden-Grenze nachsichern.

```sh
systemctl daemon-reload
systemctl enable --now infralink-backup@save.timer infralink-backup@verify.timer
systemctl list-timers 'infralink-backup*'
```

Die Sicherungen starten täglich um 00.20 und 12.20 Uhr, die Wiederherstellungsprobe um 04.15 Uhr Zürcher Zeit. Der Vortag wird nicht überschrieben. Die Software löscht keine alten Sicherungen automatisch.

## Wiederanlauf und Rückfall

1. Schreibzugriffe anhalten, Vorfallzeit und letzten freigegebenen Commit sichern. Die bestehende Datenbank unverändert lassen. Mit `bash deploy/operate.sh list` einen geeigneten Snapshot bestimmen. Alter, Ursache, Umfang und Freigabe der Wiederherstellung protokollieren.
2. Einen getrennten, leeren Cluster derselben PostgreSQL-Hauptversion im freigegebenen Schweizer Speicher starten. Datenbank, Eigentümer, leere Rollen und deren Laufzeitgrenzen wie in [backup.sh](../deploy/backup.sh) initialisieren. Für die beiden Rollen von Anwendung und Wartung als Eigentümer `infralink` das [SQL für den leeren Ersatzcluster](../deploy/recovery-roles.sql) ausführen. Nur so erhält die Eigentümerrolle beim Anlegen die für [ALTER ROLE](https://www.postgresql.org/docs/18/sql-alterrole.html) erforderliche Verwaltungsberechtigung. Die Rollenpasswörter stammen aus dem Tresor. Vor dem Restore keine Anwendungsmigrationen ausführen.
3. In einer Bash mit `set -o pipefail` und geprüfter Verbindung zum **leeren Ersatzcluster** den Datenstrom übertragen. Der folgende Aufruf erwartet einen geprüften libpq-Service `infralink_recovery` mit den erforderlichen Rechten. Keine Zugangsdaten in der Kommandozeile verwenden.

   ```sh
   bash deploy/operate.sh stream "$SNAPSHOT_ID" | pg_restore --exit-on-error --single-transaction --dbname=service=infralink_recovery
   ```

4. Eigentümer, RLS, Rechte, Migrationen, Konten, Objektzahlen und letzte Revision anhand des Kontrollstands prüfen. Rollenpasswörter beim Start des passenden Releases setzen. Ausstehende Hintergrundaufträge und aktive Sitzungen prüfen. Web, API, Anmeldung und Projektzugriffe testen. Erst nach Freigabe umschalten. Datenverlust ab dem letzten gesicherten Commit der Datenbank und Zeit bis zur vollständigen Wiederaufnahme messen. Ziele sind höchstens 24 Stunden bzw. acht Stunden.

## Gesamtausfall isoliert prüfen (#93, T-37)

`bash deploy/probe.sh <lokaler-Image-Tag>` startet die Betriebsprobe mit synthetischen Daten im privaten Netz des Probeprojekts. Für den Docker-Aufbau gelten dieselben drei Images wie im CI-Job `operations`. Die Schritte zum Wiederanlauf laufen im selben Weg nach den Alarmtests. Das Skript wählt weder die Entwicklungsdatenbank noch ein externes Sicherungsziel. Es veröffentlicht keine Ports. Die internen Prüfkonten, das Postfach und die zufälligen Kennwörter bleiben auf die Laufzeit der Probe begrenzt.

1. Die Testkonten der Bauherrschaft und der Planung mit Lesezugriff melden sich über HTTPS und je einen neu zugestellten Magic Link an. Die Bauherrschaft erfasst einen Kommentar. Ein Schreibversuch mit Lesezugriff muss mit HTTP 403 scheitern. Die Probe liest eine benannte Revision und ermittelt die gemeinsame SHA-256-Prüfsumme von Revisionsmetadaten, Dateiname und vollständigem CSV-Inhalt.
2. Der erste Kommentar liegt im verschlüsselten Restic-Snapshot. Erst danach schreibt die Bauherrschaft einen weiteren Kommentar. Vor dem Ausfall muss dieser über die Anwendung nachweisbar sein.
3. Die Uhr läuft ab dem Stopp von Web, API, Wartungsdienst und Datenbank. Erst die erfolgreich verifizierte Sicherung darf in den leeren Ersatzcluster eingespielt werden. Den erwarteten Migrationsstand liefert das Journal des gebauten API-Images. Die Probe prüft Snapshot-ID, Migrationsstand und Dateninhalt. Vor dem Start der API müssen die zwei gesicherten Sitzungen und null offene Exportaufträge vorliegen. Die dritte Sitzung entstand erst nach der Sicherung. Das bisherige Volume bleibt bis zum Ende der Probe unangetastet.
4. Nach dem Start müssen HTTPS, Bereitschaft und der Schutz bei fehlender Anmeldung funktionieren. Zwei neue Anmeldelinks, das Lesen der Revision, der unveränderte Export, verweigerte und erlaubte Schreibversuche sowie die Sichtbarkeit der Änderung beim Lesekonto gehören zur gemessenen Dauer. Nach der Rücksicherung darf nur der ältere Kommentar vorhanden sein. Nach dem erneuten Schreiben müssen beim Lesekonto genau der ältere und der neue Kommentar mit ihrem jeweiligen Wortlaut ankommen.
5. Im Protokoll stehen Sicherungszeit, Ausfallbeginn, vollständige Wiederaufnahme, das konservative Verlustfenster ab Sicherungsbeginn und die Gesamtdauer in Millisekunden. Es gelten höchstens 86’400’000 ms Datenverlust und 28’800’000 ms bis zur Wiederaufnahme. Jede fehlende Funktionsprüfung beendet den Lauf ohne Erfolgsmeldung.

Bei der lokalen Probe mit der getrennten Pilotkopie zusätzlich den Excel-Kontrollstand, Rollen, Objektzahlen, Revisionen, konkrete verlorene Änderungen und alle geprüften Exportarten protokollieren. Die fachliche Freigabe für das erneute Erfassen verlorener Änderungen liegt bei den Verantwortlichen für die Quelldaten. Die lokale Probe belegt weder den täglichen Sicherungslauf im Betrieb noch die getrennte Aufbewahrung am freigegebenen Standort. Der Betriebsnachweis bleibt offen.

## Lokale Migration (#92, T-31)

Ziel und erwartete Versionsnummer vorab aus dem freigegebenen Auftrag bzw. dem zuletzt geprüften Stand bestimmen. Die Adresse muss Host, Port und Datenbank enthalten. Der Beispielaufruf verwendet die Standardinstallation auf Port 5432 und den Ausgangsstand 0040. Keine der Angaben aus der aktuellen Verbindungsadresse oder automatisch aus der laufenden Datenbank ableiten. Auch eine reine Wiederholung setzt Rollenpasswörter und braucht den Nachweis.

1. Ziel des lokalen Compose-Projekts mit `docker compose port db 5432` prüfen. `--check` liest Ziel, Eigentümer und vollständiges Journal vor dem Anhalten der Anwendung. Nur `--from empty` akzeptiert eine leere Datenbank ohne Anwendungsrollen. Bei einem Fehler die Ursache klären.
2. Anwendung und alle Schreiber einschliesslich Wartung anhalten. Lokalen Dump in ein **geschütztes Verzeichnis ausserhalb des Repositories** schreiben. Das Beispiel verwendet Bash, eine leere Variable wird abgewiesen. Leere Testinstallationen benötigen keinen Dump.
3. Den Dump in einem frischen Container ohne Netz wiederherstellen und prüfen. Der Migrationsbefehl gleicht den Nachweis mit der Prüfsumme der Dump-Datei ab. Stand, Tabelleninhalte und Sequenzen müssen weiterhin übereinstimmen. Die Sicherung muss jünger als 24 Stunden sein. Die Dateivariante ist nur für die lokale Probe mit vertrauenswürdigen Dateien bestimmt. Die aufbewahrte Sicherung und die Nachweisdatei gegen Änderung schützen.

```sh
set -euo pipefail
umask 077
: "${BACKUP_DIR:?Geschütztes Verzeichnis angeben}"
target=127.0.0.1:5432/infralink
from=0040
vp run --filter @infralink/api db:migrate -- --target "$target" --from "$from" --check
docker build -f deploy/backup.Dockerfile -t infralink-backup:local .
# Hier die Schreiber stoppen. Ein neues Verzeichnis für jeden Stand verwenden.
dir=$(mktemp -d "$BACKUP_DIR/stand.XXXXXXXX")
docker compose exec -T db pg_dump --no-password -U infralink -d infralink -Fc > "$dir/source.dump"
docker run --rm --network none --read-only --tmpfs /tmp:mode=1777 \
  --tmpfs /var/lib/postgresql:mode=0700,uid=999,gid=999 \
  --mount "type=bind,src=$dir/source.dump,dst=/source.dump,readonly" \
  -e LOCAL_DRILL=yes infralink-backup:local verify-file "$target" > "$dir/proof.json"
vp run --filter @infralink/api db:migrate -- --target "$target" --from "$from" --proof "$dir/proof.json" --backup "$dir/source.dump"
```

Der Nutzer `postgres` im Prüfcontainer braucht Lesezugriff auf den schreibgeschützten Dump. Bei getrennten Benutzerkennungen den Zugriff gezielt gewähren, beispielsweise per ACL. Den Schutz des Verzeichnisses beibehalten. Nach erfolgreicher Migration Dienst, Anmeldung und Daten prüfen. Bei einer Abweichung am Nachweis den Zustand klären und erneut sichern. Eine Migration mit einer anderen Umgebungsdatei direkt mit `node --env-file=<Datei> apps/api/dist/migrate-cli.mjs` und denselben Argumenten starten, nachdem `vp run --filter @infralink/api build` erfolgreich war. Ein Shell-Override kann beim Paketaufruf entfallen.

## Bereitstellung (#92)

Die manuelle [GitHub-Aktion](../.github/workflows/release.yml) erwartet einen erfolgreichen Push-Lauf der CI für exakt die aktuelle SHA von `main`, die SHA als Eingabe, den unabhängig bestätigten vierstelligen Ausgangsstand der Datenbank und die Referenz des angekündigten Wartungsfensters. Erst nach Freigabe die Umgebung `production` mit geschütztem Branch und erforderlicher Prüfung einrichten. Dort `RELEASE_SSH_TARGET` in der Form `infralink@hostname`, `RELEASE_KNOWN_HOSTS` mit separat geprüftem Hostschlüssel und `RELEASE_SSH_KEY` setzen. Erst dann darf der Betrieb die Repository-Variable `INFRALINK_RELEASES_ENABLED` auf `true` setzen.

Der Zielrechner baut die Images vor der Unterbrechung. Der Ablauf prüft das festgelegte interne Ziel `db:5432/infralink` und den vorgegebenen Stand vor dem Dienststopp. Der Sicherungsprozess übergibt den Nachweis der Rücksicherung über die Standardeingabe. Seine Snapshot-ID muss der separat übermittelten ID des Sicherungslaufs entsprechen. Der Befehl prüft Ziel, Stand und Daten in derselben Verbindung wie die anschliessende Migration. Vor dem Stopp und vor der Migration wird das Zeitfenster in Europe/Zurich geprüft. Bei fehlgeschlagener Sicherung vor der Migration startet der alte Stand wieder. Für einen separaten Neustart bestehender Dienste die Compose-Optionen `up -d --no-deps --no-recreate --no-build --wait api maintenance web` nutzen, damit die Einrichtungsaufgabe für eine leere Datenbank ausbleibt. Nach einer fehlgeschlagenen Migration den Zustand prüfen und nach obigem Rückfallplan handeln. Ein erneuter Versuch mit derselben SHA setzt voraus, dass der Betrieb den fehlgeschlagenen Release überprüft und separat archiviert hat. Keine alte Version ungeprüft gegen ein neueres Schema starten. Nach erfolgreichem Start die externe HTTPS-Probe und einen berechtigten Testzugriff kontrollieren.

## Überwachung (#94)

Auf einem zweiten Schweizer Host das API-Image derselben Version bereitstellen. Dort nur [die Monitor-Konfiguration](../deploy/.env.monitor.example) unter geschütztem Pfad anlegen, mit reinen E-Mail-Adressen und einem eigenen SMTP-Zugang. Die API protokolliert Status und Millisekunden ohne URLs und Felddaten. Die [OWASP-Leitlinie zur Protokollierung](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) ist bei der Weiterleitung zu beachten.

```sh
docker compose -f deploy/compose.monitor.yaml --env-file /srv/infralink/.env.monitor up -d
docker compose -f deploy/compose.monitor.yaml --env-file /srv/infralink/.env.monitor run --rm monitor node dist/monitor-cli.mjs report 2026-12
```

Der Monitor prüft Web und API jede Minute mit je fünf Sekunden Zeitlimit. Er sichert jeden Zustandswechsel vor dem Versand im Messvolume und liefert offene Meldungen in zeitlicher Reihenfolge per SMTP nach. Je Volume darf nur ein Monitor schreiben. Bei einem Abbruch zwischen Versandbestätigung und deren Speicherung ist eine doppelte Meldung möglich. Die Monatsdatei im separaten Volume enthält nur UTC-Zeit und beide Messdauern. `null` steht für einen Ausfall. Im Bericht stehen gemessene, ausgefallene und fehlende Minuten der Geschäftszeit. Die 99,5 Prozent gelten erst für den vollständigen Monat ohne Messlücken. Vor dem Pilot die Erreichbarkeit des Meldesystems und die Eskalation bei ausbleibender Messung separat prüfen.
