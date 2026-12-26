# Prüfnachweis Prinzipschema

Erste Lieferung zu [#247](https://github.com/besart951/infralink/issues/247) · [Pflichtenheft](pflichtenheft.md) FA-801 bis FA-808, PR-20 und PR-22 · [ADR 0010](adr/0010-prinzipschema.md)

## Bedienung und Abnahme

| Schritt | Beobachtung und Gegenprobe |
| --- | --- |
| #248 · Projekt öffnen | Unter «Projekte» ein Prinzipschema öffnen, ungültige Datei korrigieren und eine Vektor-PDF laden. Original und Vorschläge lassen sich getrennt ansehen. Beim Öffnen entsteht kein Feldgerät. |
| #249, #250 · Erkennung prüfen | Symbol und Fundstelle vergleichen. Im Test bleiben Legendenzeichen ungezählt. Ein L-förmiger Raum bildet eine Zone. Ein Raum ohne Antrieb zählt zur Luftbilanz. Unbekannte Werte bleiben offen. |
| #251 · Bearbeiten | Kreis für die Position, Quadrat für den Planraum, Farbe für die Regelzone. Verschieben mit Maus oder Pfeiltasten. Beim Wechsel während der Umrissbearbeitung lassen sich die Eckpunkte behalten oder verwerfen. |
| #252 · Bilanz prüfen | Schätzungen beginnen leer. Eine eingegebene Null zählt. Die bestätigten Anschlüsse stammen aus gespeicherten Objekten. Dieselbe Geräte-ID zählt einmal. |
| #253 · Bestätigen | In der isolierten Kopie ein vorhandenes Ventil verknüpfen und ein weiteres aus einer freigegebenen Vorlage anlegen. Abbrechen und wiederholtes Bestätigen erzeugen keine zusätzlichen Geräte. |
| #257 · Zuordnung lösen | Rückfrage abbrechen, danach bestätigen, Gerät wieder verknüpfen. Vorher und nachher stimmen die Prüfsummen von Feldgeräten und BACnet-Objekten überein. |
| #254 · Ausgaben öffnen | PDF mit gedrehter Seite und zugeschnittenem Ausschnitt sowie XLSX erneut einlesen. Zusätzlich im Browser beide Dateien herunterladen, PDF-Seiten rendern und Raumwerte, Zuordnungen, Objekte und I/O mit einem zweiten Leser vergleichen. |

Die lokale Browserprüfung umfasst einen hellen Desktop, eine dunkle Mobilansicht, zwei gleichzeitige Schreibsitzungen und ein Lesekonto. Der Originalplan und alle damit erstellten Dateien bleiben ausserhalb von Git und CI. Die automatisierten Tests verwenden synthetische Pläne und das freigegebene Referenzprojekt.

### Wiederholbare Prüfungen

- T-17 · `packages/domain/tests/schematic*.test.ts` und `apps/web/src/pages/schematics/plan-pdf.test.ts` prüfen Erkennung, Mengen, Klärfälle und Zuordnungen.
- T-18 · `apps/api/tests/schematics/plan.test.ts` prüft Rechte, RLS, Datei, Versionskonflikte, Freigabe, materialisierte Geräte und die Historie mit PostgreSQL. `apps/api/tests/exports/exports.test.ts` prüft die vollständige administrative JSON-Ausgabe.
- T-18 · `PlanSheet.test.tsx` prüft Tastatur, Gesten über ein Live-Update hinweg, internen Seitenwechsel und den Schutz vor Bestätigungen während des Markierens.
- T-19 · `annotations.test.ts` und `plan-output.test.ts` prüfen die Platzierung und öffnen die generierten Dateien erneut. B5 und EDE verwenden weiterhin die bestätigte Fachliste.

## Standards

| Prüfpunkt | Befund und Korrektur |
| --- | --- |
| FA-704, FA-804 | Das Audit enthielt nur Summen und IDs. Es enthält nun Werte vor und nach der Änderung, Zeitpunkt, Konto und einen Abruf mit Rollenprüfung. |
| FA-708 | Im Konflikt konnte man nur verwerfen. Pro Feld gibt es eine Wahl und einen Versionsschutz. |
| Kapitel 7.5 | Im Mandantenexport fehlten die Plandaten. Er enthält den Stand und das Original in Base64. |
| FA-554 | Die Markierung ganzer Zeilen reichte nicht aus. Geänderte Felder und Seitenwerte sind einzeln gekennzeichnet. |
| Kapitel 7.3 | Pflicht- und Zahlenfehler stehen zusätzlich zur zentralen Meldung direkt beim Feld und sind damit verknüpft. |
| AGENTS.md | Die Prüfung auf Raumfühler gehört zur Fachlogik. Editor und Excel verwenden nun dieselbe Liste. |
| Design System | Für Zonen gab es BACnet-Typfarben. Eigenständige Zonenfarben und Nummern zeigen die Bereiche. |
| ADR 0002 | Die API validiert auch das mehrteilige Formular mit Zod. OpenAPI prüft beide Pflichtteile. |
| AGENTS.md | Erwartbare Dateifehler liefern ein Ergebnis mit einer korrigierbaren Meldung. |
| Zwei Hinweise zur Wartbarkeit | Gemeinsame Formatierung für Anschlüsse und einheitliche Angaben zum Verknüpfungsstand ersetzen die jeweiligen Duplikate. |
| Zweite Runde · FA-704 und FA-708 | Historische Räume und Zonen tragen die damals gültige Nummer und Bezeichnung. Geänderte Nummern werden auch bei einer reinen Umsortierung protokolliert. |
| Zweite Runde · Design System | Entwurfsfarben, Meldungen mit Objektbezug und primäre Dialogaktionen sind nachgeführt. |
| Zweite Runde · Wartbarkeit | Eine gemeinsame Funktion formatiert die Referenznummern für alle Ansichten. |

## Spec

| Prüfpunkt | Befund und Korrektur |
| --- | --- |
| FA-803 | Ein gemeinsamer Zentralwert reichte für getrennte Vorgaben nicht aus. Beide Richtungen können unabhängig bearbeitet werden. |
| FA-704 | Der Verlauf zeigt die tatsächlich geänderten Werte. |
| FA-708 | Bei gleichzeitigen Änderungen an demselben Feld entscheidet der Benutzer. |
| FA-807 | Im PDF fehlten Raumbezüge. Eckige Nummern verbinden die Umrisse mit einer eigenen Legende und den korrigierten Luftmengen. |
| FA-708 | Eine Bewegung über ein Live-Update hinweg konnte eine fremde BMK überschreiben. Der Beginn der Geste bestimmt den Ausgangsstand, die Geste selbst ändert nur den Ort. |
| FA-802 | Ein Blattrahmen galt selbst als Legende. Der Test deckt auch links stehende Legenden ab. |
| FA-803 | Ein Raum mit Regler ohne Mengen ging verloren. Beide fehlenden Werte bleiben sichtbar. |
| Zweite Runde · FA-803 | Ein eindeutig beschrifteter Raum ohne Mengen und ohne Regler lässt die Differenz offen. |
| Zweite Runde · FA-704 und FA-708 | Gleichnamige Ziele sind an ihren Nummern unterscheidbar. Historische Angaben werden aus dem damaligen Stand gelesen. |
| Zweite Runde · FA-806 und FA-808 | Während einer Markierung bleiben Bestätigen und Lösen gesperrt. |
| Zweite Runde · FA-554 und FA-804 | Bei interner Navigation schützt eine Rückfrage die offenen Eckpunkte. |
| Zweite Runde · T-18 | Vorlagen eines anderen Projekts lieferten je nach Freigabestatus unterschiedliche Fehlermeldungen. Die Freigabeprüfung liest nur Varianten im Planprojekt. |

In beiden Runden wurde keine fachliche Erweiterung ausserhalb der vereinbarten Lieferung festgestellt. Revisionsvergleich und weitere Produktentscheide bleiben in #255 und #256.

**Bilanz der zwei Prüfungen** · Standards 11 und 6 Befunde, am schwersten wog die unvollständige Historie. Spec 7 und 5 Befunde, am schwersten wog der mögliche Verlust einer parallel gespeicherten Änderung. Die Korrekturen sind oben jeweils der betreffenden Prüfung zugeordnet.
