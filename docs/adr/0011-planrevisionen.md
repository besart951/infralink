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

## Fundstellen und Zeitbezug (FA-813, FA-814)

In der Projektbilanz zählen nur die aktiven Revisionen. Die bestätigte Hardware folgt den materialisierten BACnet-Objekten und der Geräte-ID. Identische Plan-BMK verschiedener Geräte werden als Prüffall ausgewiesen. Verschiedene Plan-BMK, Funktionen, Signalarten und Kommunikationsangaben desselben Geräts zeigen die Fundstellen zur Prüfung. Leere Werte sind unbekannt. Eine Abweichung bewirkt keine automatische Korrektur. Die Plan-BMK bleibt von der Bezeichnung im Anlagenbestand getrennt.

Ein Link aus der Gerätesicht öffnet die berechtigte Fundstelle auf der betreffenden Seite. Die Übersicht darf weder ein fremdes Projekt noch dessen Existenz offenlegen. Ein archivierter Plan zeigt zuerst die eingefrorenen Daten. Heutige Werte werden ausschliesslich für weiterhin zugeordnete Geräte separat aufgerufen. Sie ändern weder den archivierten Plan noch seine Exporte. Der zeitliche Bezug des Archivs ist der Wechsel der Revision, die Ausgabe wird aus den gespeicherten Werten erneut erzeugt. Bei einem direkten Vergleich mit dem Vorgänger haben die damals bestätigten Paare Vorrang vor neuen Vorschlägen.
