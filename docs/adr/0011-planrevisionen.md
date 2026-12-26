# ADR 0011 · Planrevisionen im Projekt

- Stand 26.12.2026
- Grundlage FA-809 bis FA-814, PR-20, PR-22, T-20 und T-21, ADR 0010

## Kontext

Die Reihenfolge der Symbole kann sich mit jeder Lieferung ändern. Selbst ein gleicher Ort beweist keine Identität. Eine Planrevision wird unabhängig vom Bearbeitungsstand und von SPS-Freigaben geführt.

## Entscheid

Jede Lieferung behält ihr eigenes Original und die zunächst gelesene Zeichnung. Eine Reihenkennung verbindet die Lieferungen. Pro Reihe und Projekt gibt es genau einen aktiven Plan. Bestehende Pläne bekommen jeweils eine eigene Reihe. Wo die frühere Quellzeichnung fehlt, bleibt ihre Herkunft offen. Der Abgleich stellt Korrekturen bei unbekannter Herkunft zur Entscheidung.

Die Fachlogik macht Vorschläge getrennt von der Freigabe. Eine eindeutige BMK derselben Geräteart erlaubt eine Vorauswahl. Der Benutzer entscheidet über Paare, Korrekturen und Links. Ein fehlender Treffer kann im bearbeitbaren Nachfolger vor dem Abgleich markiert werden. Ungeklärte Positionen bleiben nach bewusster Zurückstellung beim aktuellen Stand erreichbar.

Die API prüft Berechtigung, beide Versionen und die Zusammengehörigkeit der Pläne unter der Projektsperre, berechnet die Übernahme erneut und archiviert den aktuellen Gerätestand in derselben Transaktion. Sie schreibt die beiden Änderungen mit Audit und Outbox. Archivierte Pläne sind schreibgeschützt. Rohdaten des PDFs bleiben ausserhalb von Protokollen. Die Projektbilanz identifiziert bestätigte Feldgeräte über die Geräte-ID.

## Folgen

Vorschau und Speicherung haben dieselbe fachliche Grundlage. Ein zweiter Tab muss bei geändertem Ausgangsstand neu prüfen. Historische Werte benötigen weiteren Speicher, bleiben dafür unabhängig von späteren Geräteänderungen verfügbar.
