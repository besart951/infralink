# GMS-Abnahme für Controller AAA

**Prüfauftrag vom 20.12.2026.** Vier CSV-Dateien je Controller sind zur technischen Prüfung freigegeben. OP-02, der Import ins Ziel-GMS und die Bestätigung des Integrators stehen aus. Das folgende
Protokoll trennt die Vereinbarung des Dateiformats von der technischen Gegenprüfung.
Grundlage ist das [Pflichtenheft, Kapitel 6.6 und 8](pflichtenheft.md).

## Lokale Prüfausgabe vom 20.12.2026 (#88, #97)

In der Controlleransicht «EDE-Prüfausgabe» wählen und das Ziel im Dialog prüfen. «ZIP erstellen» nimmt den gespeicherten Stand des gesamten Controllers einschliesslich MS/TP. Filter und offene Entwürfe schränken ihn nicht ein. Die Anwendung prüft den Projektzugriff beim Start, beim Ausführen und vor dem Download. Die Dateien sind wie andere Exporte nur für das eigene Konto verfügbar.

Die [BIG-EU-Vorlage 2.3](https://www.big-eu.org/wp-content/uploads/sites/6/2022/08/big_ede_2_3.zip) bestimmt das lokale Format. Je Controller entstehen vier Dateien `AAA_EDE.csv`, `AAA_ObjTypes.csv`, `AAA_StateTexts.csv` und `AAA_Units.csv` mit entsprechendem Controllerkürzel. UTF-8 ohne BOM, Semikolon, CRLF, Dezimalpunkt. Eingebettete Trennzeichen und Anführungszeichen werden maskiert. Der EDE-Kopf benennt die Prüfausgabe und die Zahl der Instanzvorschläge.

- Keyname entspricht dem Object Name. Die Device Instance kommt vom Controller. Die Arbeitsdaten haben Vorrang vor den historischen Excel-Fehlerwerten. Zu jeder verwendeten Typ-, B2- und Einheitennummer steht ein Eintrag in der Begleittabelle.
- Vorhandene Objektinstanzen bleiben unverändert. B5 liefert keine eigenen Objektinstanzen. Die Prüfausgabe schlägt dafür je Typ in Namensreihenfolge freie Nummern vor. Nach Umbenennungen, Ergänzungen oder Löschungen können diese Vorschläge anders ausfallen. **Keine dauerhafte GMS-Identität.** Kein automatisches Zurückschreiben.
- Numerische High_Limit und Low_Limit werden aus AN übernommen. Grenzen mit Platzhaltern bleiben leer. Leere Einheitenfelder werden bei eindeutigen Einheitenangaben in AN ergänzt. Unbekannte Einheiten in AT, Widersprüche zwischen AT und AN, ungültige oder doppelte Nummern und nicht auflösbare B2-Verweise verhindern ein unvollständiges Paket.

Der [lokale Rückvergleich](../README.md#b5-rückvergleich-t-03) fordert die drei Pakete an und prüft Tabellenbreiten, Referenzmengen und Eindeutigkeit. Ein separater CSV-Leser hat ausserdem die drei in Chrome per Tastatur heruntergeladenen ZIPs gegen den lokalen Datenbankstand geprüft. Die Object Names, Beschreibungen, Geräteinstanzen, Typen, Meldeklassen, geordneten Zustände und numerischen Grenzen stimmten überein. Es blieb keine Objektinstanz im Arbeitsstand zurück. Die Zahlen sind Objektzeilen mit dem jeweiligen Feld.

| Controller | Objekte | Instanzvorschläge | Zustandstext | Einheit | Grenzwertpaar |
| --- | ---: | ---: | ---: | ---: | ---: |
| AAA | 663 | 663 | 261 | 175 | 15 |
| BAA | 820 | 820 | 214 | 394 | 21 |
| CAA | 407 | 407 | 96 | 199 | 8 |
| Gesamt | 1’890 | 1’890 | 571 | 768 | 44 |

Die technische Prüfung ist lokal wiederholbar. Für den echten T-12 bleiben die verbindliche Zieldefinition und ein unabhängiger Export des importierten Bestands erforderlich.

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
Bei leerer Objektliste im Zielauszug müssen alle Sollobjekte als fehlend gemeldet werden. Eine leere Soll-Liste ist ungültig.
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

## Programmierte Instanzen prüfen (FA-823)

1. Im Kopf der geöffneten SPS «Instanzen» wählen. Für die Vorschau einen bestätigten Auszug aus der laufenden Steuerung oder dem Engineering verwenden. Die eigene EDE-Prüfausgabe enthält gegebenenfalls nur Vorschläge.
2. Art und Stand angeben, die JSON-Datei wählen und die Herkunft bestätigen. Die Vorschau vergleicht vollständige Namen, Typ und Device Instance. Angaben in der Datei bleiben exakt erhalten, auch Leerzeichen und Grossschreibung.
3. MTE und in der Ausführung auch berechtigte Unternehmer können eindeutige Zeilen gemeinsam bestätigen. Planer können im Entwurf die Vorschau prüfen. Bei einer Änderung eine Position und den vollständigen Zielnamen wählen, den bisherigen und neuen Wert prüfen und die Zuordnung begründen. Widersprüchliche oder fehlende Zeilen fachlich klären. Ein Wechsel der Quelle oder ein veralteter Arbeitsstand erfordert eine neue Vorschau.
4. Die Historie zeigt den Stand jeder Übernahme, die Prüfsumme des Originals und die Zuordnung der einzelnen Positionen. Die Ursprungsdatei verbleibt bei der zuständigen Stelle. Weder die Zuordnung noch der technische Rückvergleich bestätigen die Abnahme im Ziel-GMS.

Das interne Austauschformat ist eine UTF-8-JSON-Datei. Beispiel für ein Ventil in BAA mit der programmierten Ausgangsinstanz 27.

```json
{
  "controller": "BAA",
  "deviceInstance": 1501228,
  "objects": [
    { "type": "AO", "objectName": "B015_228_2111_BAA_R03Vtl14_AO01", "instanceNumber": 27 }
  ]
}
```

Pro Datei eine SPS samt allfälligen MS/TP-Objekten. Die zulässigen Nummern reichen von 0 bis 4’194’302. Die Reihenfolge ist für die Zuordnung unerheblich. Das Format darf zusätzlich die Felder `unitCode` und `stateTexts` des internen T-12-Vergleichs enthalten. Sie ändern keine B5-Daten. Die GMS-Zielvorgabe bleibt offen.

## EDE 2.3 · InfraLink 1 (FA-824)

Dieser Formatstand ist der lokale Vorschlag zu OP-02. Die Freigabe einer einzelnen Lieferung durch die Bauherrschaft ist unabhängig von der Vereinbarung zum Zielformat. Das Zielsystem und der reale Import sind weiter offen.

| Datei je SPS am Beispiel AAA | Inhalt der ersten Version |
| --- | --- |
| `AAA_EDE.csv` | 17 Spalten, pro Objekt eine Zeile. Der Keyname und der Object Name sind der vollständige B5-Arbeitsname. Die ersten fünf Felder sind im Vorschlag Pflichtfelder. |
| `AAA_StateTexts.csv` | B2-Referenz und die verwendeten Zustandstexte in Reihenfolge. Das erste und zweite Feld dienen auch als Inaktiv- und Aktivtext. |
| `AAA_Units.csv` | BACnet Engineering Units als Code und Bezeichnung, beispielsweise Code 62 für °C. |
| `AAA_ObjTypes.csv` | Verwendete BACnet-Objekttypen mit Code und Bezeichnung. |

Die Dateien werden mit UTF-8 ohne BOM, Semikolon und CRLF erzeugt. Ein ZIP enthält genau diese vier CSV-Dateien. Die bei der Vorbereitung angezeigten SHA-256-Prüfsummen beziehen sich auf die einzelnen unveränderten Dateiinhalte und das ZIP. Für das Archiv braucht es keine fünfte Datei.

### Kopfzeilen des lokalen Vorschlags

Jede Zeile hat die Breite ihrer Tabelle. Rechts fehlende Felder bleiben leer. Die acht Kopfzeilen der Datei `AAA_EDE.csv` stehen vor dem ersten Objekt. Die folgende Übersicht zeigt die belegten Felder einer Lieferung vom 28. Dezember 2026 mit vollständig bestätigten Instanzen. Zeile 2 zählt für die separate Prüfausgabe allfällige Vorschläge mit.

| Zeile | Feld 1 | Weitere Felder |
| --- | --- | --- |
| 1 | `# Engineering-Data-Exchange - B.I.G.-EU` | leer |
| 2 | `PROJECT_NAME` | `AAA – Prüfausgabe (0 Instanzvorschläge)` |
| 3 | `VERSION_OF_REFERENCEFILE` | `1` |
| 4 | `TIMESTAMP_OF_LAST_CHANGE` | `2026-12-28` (Schweizer Kalendertag der Erstellung) |
| 5 | `AUTHOR_OF_LAST_CHANGE` | `InfraLink` |
| 6 | `VERSION_OF_LAYOUT` | `2.3` |
| 7 | `#mandatory` | Feld 2 bis 5 jeweils `mandatory`, Feld 6 bis 17 jeweils `optional` |
| 8 | `# keyname` | siehe vollständige Feldfolge unten |

```csv
# keyname;device obj.-instance;object-name;object-type;object-instance;description;present-value-default;min-present-value;max-present-value;settable;supports COV;hi-limit;low-limit;state-text-reference;unit-code;vendor-specific-address;notification-class
```

Die drei Begleittabellen beginnen jeweils mit zwei Kopfzeilen. Die erste hat nur ein belegtes Feld. In der zweiten stehen folgende Bezeichnungen.

| Datei | Zeile 1 | Zeile 2 | Breite |
| --- | --- | --- | --- |
| `AAA_StateTexts.csv` | `#State Text Reference` | `#Reference Number;Text 1 or Inactive-Text;Text 2 or Active-Text` | Mindestens drei Felder. Für längere Listen folgen `Text 3`, `Text 4` usw. bis zur grössten Anzahl Zustände. |
| `AAA_Units.csv` | `#Encoding of BACnet Engineering Units` | `#Code;Unit Text` | Zwei Felder |
| `AAA_ObjTypes.csv` | `#Encoding of BACnet Object Types` | `#Code;Object Type;;` | Vier Felder. Feld 3 und 4 bleiben auch in den Datenzeilen leer. |

### Zuordnung der Datenfelder

| Position in EDE | Feld des Vorschlags |
| --- | --- |
| 1–5 | Keyname, Device Instance, Object Name, numerischer BACnet-Objekttyp, programmierte Objektinstanz |
| 6 | Description |
| 7–11 | Vorgabewert, Minimum, Maximum, Schreibbarkeit, COV-Unterstützung bleiben leer |
| 12–13 | Hi-Limit und Low-Limit |
| 14–15 | Referenz auf Zustandstexte und Einheitencode |
| 16–17 | Herstellerspezifische Adresse bleibt leer, danach Meldeklasse |

Zur lokalen Kontrolle den synthetischen Fall aus Abschnitt 2 verwenden. In der Controlleransicht «Instanzen» öffnen und alle programmierten Nummern belegen. Unter «Lieferungen» den gespeicherten Arbeitsstand vorbereiten. Version, Quellen und vier Dateisummen prüfen. Als Bauherrschaft den gewählten Stand ausdrücklich zur Übergabe freigeben. Nach einer Änderung im Arbeitsstand das Archiv derselben Nummer erneut öffnen und die Prüfsummen vergleichen. Bei Änderungen am Zielformat eine neue Version des Vorschlags anlegen. Das bisherige Archiv und die Referenz für T-12 bleiben erhalten.

## 4 · Rückauszug in InfraLink prüfen (FA-825)

1. Als MTE im Controller «Lieferungen» öffnen und den für den Import freigegebenen Stand auswählen. Paketprüfsumme und Stand mit dem Importprotokoll abgleichen.
2. «GMS vergleichen» öffnen. Den unabhängigen JSON-Auszug nach Abschnitt 2 wählen. Jede Zeile enthält auch die Einheit und die geordnete Zustandsliste. Bei einem leeren Zielbestand meldet die Vorschau alle Sollobjekte als fehlend.
3. Bei Abweichungen im Dialog die betroffenen Objekte prüfen. Beispiel für T-34 ist eine Vertauschung von «Kühlen» und «Heizen» bei identischen Anzahlen. Der Vergleich ändert weder die Liste noch die Lieferung.
4. Für die lokale Probe eine Testkennung verwenden. Einen Integratornachweis erst bei vorliegendem externem Importprotokoll mit Verweis in der zugriffsgeschützten Ablage erfassen. Nur die Kennung angeben, etwa `PRUEFUNG-2026-17`. Punkte nur vor numerischen Kennungsteilen wie `Nachweis.17` verwenden. Keine Namen, URLs, Passwörter oder Zugriffstoken eintragen.
5. Die Detailzeilen bleiben nur für diesen Vergleich sichtbar. Für einen Nachtest die Datei erneut auswählen. Die früheren Läufe mit Summen und Prüfsummen bleiben erhalten. Die Prüfungen und die externe Bestätigung gemäss Abschnitt 3 sind weiterhin erforderlich.
