# ADR 0009 · Betrieb und lokale Abnahme

20.12.2026 · Kapitel 7.2 und 7.5 · #92 bis #96 · Ergänzung zu [ADR 0001](0001-backend-datenbank-auth-hosting.md)

## Entscheid

Die Bereitstellung verwendet weiterhin Docker Compose auf einem Schweizer VPS. CI baut die Container in einer abgeschotteten Testumgebung nach. Ein produktiver Lauf ist ein eigener, geschützter Vorgang. Der Freigabestand, ein angekündigtes Wartungsfenster und eine überprüfte Sicherung müssen vor dem Eingriff vorliegen. Es gibt keinen automatischen Wechsel auf ein älteres Datenbankschema.

Der Datenbank-Dump wird über die Eigentümerrolle erzeugt und von restic verschlüsselt in einen separaten Speicher übertragen. Nur der Sicherungsprozess erhält den Repository-Zugang. Die Wiederherstellung wird in einem leeren PostgreSQL-Cluster getestet. Rollenpasswörter und Konfiguration werden getrennt verwahrt. Diese Sicherung enthält alle Mandanten. Die Zugriffsbeschränkungen gelten auch für die Wiederherstellungsumgebung.

Die Verfügbarkeitsmessung läuft separat vom Anwendungsserver. Eine Minute zählt nur dann als erfolgreich, wenn Web und API erreichbar sind. Mehrere Messungen derselben Minute ergeben höchstens einen Wert. Ein Ausfall hat Vorrang. Eine positive Abnahme setzt einen vollständig abgeschlossenen lokalen Kalendermonat ohne fehlende Messminuten voraus. Massgebend sind volle Minuten Montag bis Freitag von 07.00 bis vor 19.00 Uhr in Europe/Zurich. Auch ausserhalb dieser Zeit wird alarmiert.

## Folgen

- `/health` prüft den Prozess. `/ready` prüft die erforderlichen Tabellen, Spalten, Leserechte und die wirksame Row Level Security mit den Rechten der App, ohne Mandantendaten auszugeben. Ein Zustand 503 stoppt den Start der Webschicht.
- Die API protokolliert im Produktionsmodus HTTP-Methode, Antwortstatus und Dauer. Pfade, Request-Daten, Konten, E-Mail-Adressen und Datenbankfehlertexte sind keine Messwerte. Ein Verbindungsabbruch wird mit 499 protokolliert.
- Die Überwachung benötigt nur die öffentlichen HTTPS-Adressen und einen SMTP-Zugang. Der Betrieb prüft die Erreichbarkeit des Messrechners und dessen Alarmweg separat. Bei SMTP-Ausfall verbleiben alle ausstehenden Zustandsänderungen mit ursprünglicher Messzeit in der lokalen Warteschlange. Erst nach erfolgreichem Versand wird die jeweilige Meldung entfernt.
- Das lokale Protokoll belegt die technische Funktion. Die tatsächliche Verfügbarkeit, der Betrieb bei Infomaniak und die Freigabe durch die Fachrollen werden gesondert nachgewiesen.
