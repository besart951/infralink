# GMS-Abnahme für Controller AAA

**Prüfauftrag vom 20.12.2026.** Vier CSV-Dateien je Controller sind zur technischen Prüfung freigegeben. OP-02, der Import ins Ziel-GMS und die Bestätigung des Integrators stehen aus. Das folgende
Protokoll trennt die Vereinbarung des Dateiformats von der technischen Gegenprüfung.
Grundlage ist das [Pflichtenheft, Kapitel 6.6 und 8](pflichtenheft.md).

## 1 · Übergabe mit dem Integrator vereinbaren (#142)

Zielsystem und Version ___ · Importmodul und Version ___ · zuständige Rollen ___ ·
Stand der Vereinbarung ___ · Referenz auf freigegebene Spezifikation ___.

| Punkt | Ausgangslage nach Kapitel 6.6 | Bestätigung oder begründete Abweichung |
| --- | --- | --- |
| Umfang | Vier Dateien pro Controller als Vorschlag. Controller oder Projekt entscheiden, Zuordnung von MS/TP-Geräten festhalten. | offen |
| Format | EDE mindestens 2.3. Genaue Version, Dateinamen, Reihenfolge und Paketstruktur angeben. | offen |
| CSV | UTF-8 und Semikolon. BOM, Zeilenenden, Anführungszeichen, leere Werte und Dezimalzeichen festlegen. | offen |
| EDE | Objektdaten und Referenzen gemäss Spaltenliste unten. | offen |
| StateTexts | Referenznummern aus B2 und geordnete Zustandstexte. Nummerierung und Umgang mit unbenutzten Einträgen klären. | offen |
| UnitTexts | Verwendete Einheiten als BACnet Engineering Units. Zuordnung von InfraLink-Einheit zu Code und Text bestätigen. | offen |
| ObjectTypes | Verwendete BACnet-Objekttypen. Erwartete Codes und Schreibweise festlegen. | offen |

Für jede Tabelle die exakten Zielspalten einschliesslich Kopfzeilen, Position,
Datentyp, Pflichtstatus, zulässigem Leerwert und Beispiel dokumentieren. Je weitere
Zielspalte eine Zeile ergänzen. Der Integrator bestätigt die endgültige Zuordnung.

| EDE-Inhalt | Zu klärende Abbildung | Zielspalte, Position, Typ, Pflicht, Leerwert, Beispiel |
| --- | --- | --- |
| Keyname | Bildungsregel und Stabilität beim Umbenennen | offen |
| Device Instance | Controller und ggf. MS/TP-Zuordnung | offen |
| Object Name | Vollständiger Name nach Mandantenschema | offen |
| Objekttyp | Verweis auf ObjectTypes | offen |
| Instanznummer | Eindeutig pro Typ und Controller, Adresse allein genügt nicht (PR-12) | offen |
| Description | Länge, Umlaute und eingebettetes Semikolon | offen |
| Hi-Limit | Ableitung aus Alarm/Definition, fehlende Grenze | offen |
| Low-Limit | Ableitung aus Alarm/Definition, fehlende Grenze | offen |
| Zustandstext-Referenz | Verweis auf StateTexts und Reihenfolge | offen |
| Einheit | Verweis auf UnitTexts und Code für einheitenlose Werte | offen |

**Freigabe für #88** · Abweichungen zum Pflichtenheft und Entscheid ___ ·
Version und Datum ___ · Bestätigung GMS-Integrator ___ · Bestätigung MTE ___.
Solange Punkte ungeklärt sind, bleibt #142 offen. Keine Formatannahmen aus dem
Prüfbeispiel in den Export übernehmen.

## 2 · Synthetischer Prüffall für #88

Das Beispiel enthält zwei Objekte unterschiedlicher Typen mit derselben Instanznummer
am Controller AAA. Für die Importprobe als Description des AI-Objekts
`Temperatur Süd; Messwert` verwenden und Zeichensatz sowie Feldtrennung kontrollieren.
Die Werte im Beispiel sind synthetisch. Die freigegebene Zuordnung der Einheiten und
Zustandstexte aus Abschnitt 1 ist für den echten Lauf massgebend.

Das folgende JSON ist das interne Vergleichsformat für je einen Auszug aus Quelle
und Ziel. Es ist unabhängig vom vereinbarten EDE-Dateilayout.

```json
{
  "controller": "AAA",
  "deviceInstance": 1501227,
  "objects": [
    {
      "type": "AI",
      "instanceNumber": 1,
      "objectName": "B015_228_2111_AAA_R03Tem01_AI01",
      "stateTexts": [],
      "unitCode": 62
    },
    {
      "type": "MV",
      "instanceNumber": 1,
      "objectName": "B015_228_2111_AAA_R03Vtl01_MV01",
      "stateTexts": ["Aus", "Kühlen", "Heizen"],
      "unitCode": null
    }
  ]
}
```

Für eine lokale Probe zwei separate Dateien ausserhalb des Repositorys anlegen.
Die Objektreihenfolge im zweiten Auszug umkehren. Der Vergleich muss übereinstimmen.
Danach nur im zweiten Auszug die Zustände «Heizen» und «Kühlen» vertauschen.
Der Vergleich muss mit `stateTexts=1` und Exitcode 1 enden. Die automatisierten
Prüfungen decken auch fehlende, zusätzliche und doppelte Objekte ab.

```sh
vp test apps/api/tests/exports/t12-compare.test.ts
node apps/api/tests/exports/t12-cli.ts /pfad/quelle.json /pfad/ziel.json
```

## 3 · T-12 im Zielsystem abnehmen (#143)

1. Erst nach #142 und implementiertem Export aus #88 den für die Prüfung freigegebenen
   Stand von AAA festhalten. Vollständigen Soll-Auszug aus diesem Stand bilden.
   Keine hochgeladenen Originale oder Rohprotokolle in GitHub ablegen.
2. Export erzeugen. Umfang, Dateinamen, Kopfzeilen, Pflichtspalten, Kodierung,
   Grenzwerte und Auflösung aller Verweise gegen Abschnitt 1 prüfen. Bei Projektpaketen
   die Gesamtheit der Dateien prüfen und AAA für den Vergleich eindeutig abgrenzen.
3. Vor dem Import einen leeren AAA-Bestand im vereinbarten Testbereich nachweisen.
   Bei einem bestehenden Testbestand alternativ für jedes Objekt die Übernahme
   anhand des aktuellen Importprotokolls belegen. Altobjekte könnten sonst fehlende
   Zeilen verdecken. Ohne manuelles Bearbeiten importieren. Fehler, Warnungen,
   übersprungene Zeilen und Eingriffe erfassen. Bei Fehlern, übersprungenen
   Sollobjekten, fehlendem Übernahmenachweis oder Nacharbeit ist der Lauf gescheitert.
4. Einen unabhängigen Ist-Auszug aus dem importierten GMS-Bestand erzeugen.
   Beide Auszüge mit derselben vereinbarten Zuordnung ins JSON-Format überführen.
   Alle Objekte von AAA aufnehmen. Fehlende Instanzen, unbekannte Einheiten oder
   unaufgelöste Referenzen als Fehler festhalten. Nur fachlich leere Zustände als
   `[]` und echte fehlende Einheiten als `null` darstellen. Namen und Reihenfolge der
   Zustände unverändert lassen. Keine Korrekturen beim Überführen.
5. Vergleich lokal wie oben ausführen. Beide Dateien müssen UTF-8 enthalten.
   Gleiche Device Instance, Typ und Instanznummer identifizieren ein Objekt.
   `missing` und `extra` zählen fehlende und zusätzliche Schlüssel. `names`,
   `stateTexts` und `units` zählen je die abweichenden Objekte mit gleichem Schlüssel.
   Exitcode 0 bedeutet vollständige Übereinstimmung dieser Felder. Bei Exitcode 1
   den Fehlercode oder die Zähler prüfen. Bei jedem anderen Fehler den Lauf wiederholen.
6. Description, Keyname, Grenzwerte und Begleittabellen zusätzlich im GMS prüfen.
   Der Vergleich liest keine EDE-Dateien und überprüft weder die Herkunft der
   Auszüge noch die Vollständigkeit gegenüber dem realen Controller. Die Objektzahl
   deshalb zusätzlich gegen die unabhängigen Summen in beiden Systemen prüfen.

| Nachweis für den anonymisierten Bericht | Ergebnis |
| --- | --- |
| Laufkennung, Datum, Controller, Revision, Katalogstand, InfraLink-Version | offen |
| OP-02-Version, EDE-Version, GMS und Importmodul mit Version | offen |
| Paketinhalt, Prüfsummen und geschützte Referenz auf Importprotokoll | offen |
| Ausgangsbestand und Übernahmenachweis dieses Laufs | offen |
| Anzahl Quelle / Export / importiert / Zielbestand / übersprungen | offen |
| Fehler, Warnungen mit Bewertung, manuelle Eingriffe | offen |
| Ergebnis des lokalen Vergleichs und Kontrolle der übrigen Spalten | offen |
| Folgeissues bei Abweichungen und Wiederholungslauf | offen |
| Entscheid mit Datum und Bestätigung durch Integrator | offen |

T-12 nur bei nachweislich vollständigem und fehlerfreiem Import ohne Nacharbeit, deckungsgleichem Bestand und
dokumentierter Bestätigung des Integrators abschliessen. Nachweis in #143 und #147
verlinken. Eine grüne automatisierte Prüfung allein lässt die Abnahme offen.
