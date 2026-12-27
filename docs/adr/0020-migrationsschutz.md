# 0020 · Migrationsziel und Sicherungsnachweis

27.12.2026 · #92, T-31 · Ergänzung zu [ADR 0009](0009-betriebspruefungen.md)

## Ausgangslage

Ein Aufruf über den Paketmanager übernahm die Verbindungsadresse aus der lokalen Konfiguration. Dadurch erreichte 0029 vor der vorgesehenen Sicherung die lokale Entwicklungsdatenbank. Die Planablage war leer. Das Passwort der Anwendungsrolle wurde ebenfalls gesetzt. Die fachlichen Daten blieben unverändert.

## Entscheid

Der Aufrufer benennt Host, Port, Datenbank und Ausgangsstand ausdrücklich. Diese Angaben kommen unabhängig von der Verbindungsadresse über die Befehlszeile. Der Befehl prüft den tatsächlichen Datenbanknamen, die Eigentümerrolle und das vollständige Drizzle-Journal einschliesslich Zeitstempel und Prüfsummen. Die Bereitstellung prüft vor dem Dienststopp und erneut vor dem Schreiben. Die erste Einrichtung setzt eine leere Datenbank ohne vorhandene Anwendungsrollen voraus.

Für einen bestehenden Stand erzeugt der Sicherungsprozess nach erfolgreicher Rücksicherung in einer getrennten Umgebung einen Nachweis. Dieser enthält den Sicherungsbezug, den Stand und eine Prüfsumme der gesicherten Tabellen und Sequenzen. Der Migrationsprozess vergleicht sie mit dem gesperrten Ziel. Beim lokalen Dateinachweis berechnet der Befehl die Prüfsumme der Sicherungsdatei selbst. In der Bereitstellung vergleicht er die Snapshot-ID des Schreibvorgangs mit derjenigen der Rücksicherung. Die Sicherungszugänge bleiben beim Sicherungsprozess. Der Nachweis ist wie die Sicherung vor Fremdzugriff oder Änderung zu schützen. Er ist kein Ersatz für eine vertrauenswürdige Betriebsrolle.

## Folgen

Der zusätzliche Leseaufwand während des Wartungsfensters ist beabsichtigt. Jede zwischenzeitliche Datenänderung erfordert eine neue Sicherung. Eine reine Versionsangabe würde auch für eine andere Datenbank mit gleichem Schema passen. Die Anwendung erhält keine Rechte für Sicherung oder Migration. Zugangsdaten gehören weder in die Aufrufparameter noch ins Protokoll. Die Betriebsprobe läuft ausschliesslich auf isolierten Instanzen.
