# 0014 · Funktionsbeschrieb pro Projekt und SPS

Angenommen für FA-817, T-24 und #263. Ergänzt ADR 0002, 0003 und 0004.

## Bibliothek und Projekt

Die Katalogverantwortlichen prüfen die Fachquelle und veröffentlichen einen benannten Baustein mit Text, Parameterdefinitionen, Gerätereferenzen und Prüfschritten. Die Bibliothek gilt pro Mandant. Sie enthält weder projektspezifische Werte noch Geräte-IDs. Eine explizit bestätigte Freigabe erzeugt eine unveränderliche Fassung. Eine neue Fassung löst keine Änderung an einem Projekt aus.

Ein Funktionsbeschrieb gehört zur Kombination aus offenem Projekt und SPS. Zum Bearbeiten gelten die vorhandenen Struktur- und Ausführungsrechte der SPS. Mehrere Anwendungen derselben Freigabe erhalten getrennte Identitäten. Der Text und die Werte werden pro Anwendung bearbeitet. Der Vergleich zeigt Unterschiede zur Freigabe und zwischen gespeicherten Ständen. Die Fachquelle und die Prüfschritte der gewählten Fassung bleiben erhalten.

## Bezug auf die Objektliste

Die Person am Projekt wählt ein konkretes Feldgerät und gegebenenfalls einen seiner materialisierten Datenpunkte und bestätigt diesen Bezug. Der Server prüft Identität, Zugehörigkeit, Version und Namen vor dem Speichern. Nach späterer Änderung der Fachdaten muss die Auswahl beim nächsten Speichern neu bestätigt oder gelöst werden. Leere Werte bleiben offen, auch im Dokument. Die Ziffer 0 ist ein angegebener Wert. Es gibt keine Ableitung aus einem Schema, einem Plan-BMK oder dem blossen Fehlen eines Werts.

## Stände und Ausgaben

Jedes Speichern erzeugt unter der Controller-Sperre eine unveränderliche Fassung. Das bestehende Historierecht schützt ältere Stände. Der aktuelle Beschrieb und die Freigaben sind mit Leserecht verfügbar. Konflikte bleiben im offenen Tab. Bei Überschneidungen wird feldweise entschieden. Audit und Outbox geben den betroffenen Stand bekannt. Der administrative Mandantenexport enthält die Stände.

Word und PDF beruhen auf derselben Gliederung aus gespeicherten Projektwerten, bestätigten Namen und der unveränderlichen Bibliotheksfassung. Beide enthalten die fachliche Herkunft, die Versionsangaben, die offenen Felder und die erwarteten Ergebnisse. Ein Prüfauftrag ist noch kein Nachweis der Ausführung. B5 und die Namensbildung bleiben unverändert.
