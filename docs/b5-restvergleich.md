# B5-Rückvergleich zu #127 und #214

## Stand nach dem Referenzexport vom 20.12.2026

Die 362 Befunde betreffen 17 Kategorien aus den Controllerblättern B–BG. Ein Befund kann eine einzelne Zelle, eine ganze Zeile oder einen doppelten Namen bezeichnen. Im lokalen Vergleich wurden alle 1’890 BACnet-Objekte übernommen. Die Referenzausgabe hat 339 Abweichungen weniger. Bei allen eindeutig zugeordneten Zeilen stimmen die verglichenen Werte überein. Der direkte Vergleich meldet weiterhin 23 Unterschiede. Für alle 23 ist die Herkunft vollständig nachgewiesen.

| Issue | Kategorie | Arbeitsstand | Referenzausgabe |
| --- | --- | ---: | ---: |
| #210 | Kopf 7, Revisionsdatum 3, Überschriften 6, Randabstand in AV 3, Beschriftungen L/M 6 | 25 | 0 |
| #211 | Teilblöcke 38, Namen im ersten Block 2 | 40 | 0 |
| #212 | AU und AV an Kopfzeilen, je 64 | 128 | 0 |
| #212 | Trennzeilen ohne Namen | 11 | 11 |
| #213, #123 | Randabstände in C/S 8, Länge in T 4 | 12 | 0 |
| #124 | Historische B4-Prüfergebnisse | 104 | 0 |
| #125 | AO mit anderer Nummer für dieselbe Zustandsfolge 14, widersprüchliche Nummer 1 | 15 | 0 |
| #126 | Typmarkierungen 4, Typsummen 11 | 15 | 0 |
| #122 | Identität 10, Doppelungen 2 | 12 | 12 |
| **Gesamt** | **Controllerblätter** | **362** | **23** |

Die 23 Meldungen ergeben sich aus 17 Quellzeilen. Elf Trennzeilen tragen nur AU und AV. Vier Zeilen betreffen zwei doppelt verwendete Gerätenamen, zwei weitere einen fehlenden Anlagecode und einen abweichenden Raumcode. Der Vergleich zählt bei Mehrdeutigkeit auch die Gegenseite und die Doppelungen. Das erste Blatt «Referenzausgabe» führt die ursprünglichen Zeilennummern, Namen und Stempel auf. Bei abweichenden Namen steht das Importziel daneben. Das Blatt «Quellzeilen» enthält die 17 Zeilen mit allen ursprünglichen Werten in B–BG. Die Prüfung verlangt pro Zeile genau einen vollständigen Nachweis und kontrolliert die Zuordnung in den Controllerblättern. Ein fehlender oder doppelter Beleg, ein geänderter Wert oder ein unpassendes Ziel lässt die Prüfung scheitern. Die Auswahl von Zielnamen im isolierten Test ist keine fachliche Freigabe.

**Beilagen und Fachprüfung.** Von zwei separat gezählten Abweichungen bei Apparatebezeichnungen bleibt ein mehrdeutiges Kürzel. Alle drei Quellbezeichnungen stehen im Herkunftsblatt. Die Referenzausgabe ergänzt fehlende B2-Nummern aus der Quelle. Ein ungültiger Quellverweis sowie 15 fehlerhafte Typmarkierungen und Summen sind wie vereinbart reproduzierbar. Der reguläre Export hat keine dieser Prüfverletzungen. T-01 bestätigt die 21 Anlagecodes der Anlagedatenbank und der B5-Anlageblöcke. T-02 bestätigt [34 B4-Quellzeilen für 33 Geräte](b4-abgleich.md) und separat ein Gerät ohne Anlagecode.

## Excel-Prüfung zu #127

Stand `2fa07b0` mit Master V2.2.3. AAA 663, BAA 820, CAA 407. Beide Browserdownloads wurden schreibgeschützt mit Microsoft Excel 16.0 geöffnet und ohne Speichern geschlossen. Die Arbeitsmappe hat sieben Blätter, die Referenz neun einschliesslich der 17 Quellzeilen. Keine Makros, alle vier Beilagen vorhanden und die Prüfsummen vor und nach dem Öffnen identisch. Die Zellprüfung erfolgt separat im T-03-Rückvergleich.

Erneuter automatischer Lauf am 20.12.2026 mit `a4f5927`, Testkatalog «T-03» aus Master V2.2.3 und einem frischen PostgreSQL-Cluster. 14 Prüfungen einschliesslich der beiden Browserdownloads bestanden. T-01 lieferte vor und nach B5 dieselben 21 Anlagen. Die Wiederholung übernahm kein weiteres Gerät oder Objekt. Der Herkunftsvergleich wies wiederum 23 Rohmeldungen, 17 Quellzeilen und keine ungeklärte Abweichung aus. Die Prüfung der drei [EDE-Pakete](gms-abnahme.md) blieb von der Zielabnahme getrennt.

Am 21.12.2026 den Stand `27aa9d3` erneut gegen beide Originaldateien und mit den beiden XLSX-Downloads geprüft. Alle 14 Tests bestanden. Wieder 21 Anlagen vor und nach B5, keine Neuanlage beim Wiederholen, 34 B4-Quellzeilen für 33 Geräte und separat eine Zeile ohne Anlagecode. Den 362 Unterschieden der Arbeitsausgabe stehen 23 Rohmeldungen der Referenzausgabe gegenüber. Alle 17 erwarteten Quellzeilen waren vollständig belegt, kein Beleg blieb ohne Zuordnung. Die [Integrationsprüfung](integrationspruefung.md) führt auch die weiteren T-Tests und ausstehenden Fachabnahmen auf.

Wiederholbar unter Windows mit lokalem Excel und PowerShell. Nur die unveränderten InfraLink-Downloads verwenden.

```powershell
./deploy/test-b5-excel.ps1 -Reference 'C:\Daten\Referenz.xlsx' -Working 'C:\Daten\Arbeitsstand.xlsx'
```

## Bedienung und Nachweis

Nach Migration 0023 und vollständigem Erstimport im Schrank «B5 exportieren» für den Arbeitsstand oder «B5-Referenz» für den historischen Vergleich wählen. Ältere Importe ohne vollständige Quellzeilen lassen sich durch die Migration allein nicht rekonstruieren. Für den Nachweis die Quelldatei in eine getrennte, leere Testumgebung importieren. Ein selektiver Folgeimport ersetzt die erste Referenz nicht. Spätere Ergänzungen erscheinen mit ihren aktuellen Werten.

In der [lokalen Prüfung](../README.md#b5-rückvergleich-t-03) wählt `$env:T03_REFERENCE = '1'` den zusätzlichen Auftrag. Die Prüfung bleibt absichtlich streng. Sie meldet auch die bewahrten Fehler. Die folgende ergänzende Prüfung liest die tatsächlich heruntergeladenen Arbeitsmappen in einer eigenen PowerShell-Sitzung. Sie prüft die Herkunft jeder nicht paarbaren Zeile und die Trennung der Fachprüfung.

```powershell
$env:T03_UI_SOURCE = 'C:\Daten\Objektliste.xlsm'
$env:T03_UI_REFERENCE = 'C:\Daten\Referenz.xlsx'
$env:T03_UI_REGULAR = 'C:\Daten\Arbeitsstand.xlsx'
vp test apps/api/tests/imports/b5-comparison.test.ts
```

## Ausgangsstand am 14.12.2026

Historischer Stand vom 14.12.2026 vor Einführung des Referenzexports gemäss [README](../README.md#b5-rückvergleich-t-03). Alle 1890 Objekte wurden im isolierten Test übernommen. Die Testauswahl für Namenswechsel ist keine fachliche Bestätigung. Die damalige T-02-Auswertung zählte 33 eindeutige Geräte mit unbekannter Kombination und eines ohne Anlagecode. T-03 zählt 362 Befunde. Ein Befund kann eine ganze Zeile, einen doppelten Namen oder eine einzelne Zelle betreffen.

## Zähler gemäss FA-553 und PR-20

| Controller | Objekte | DO | AO | DI | AI | Falsche Markierungen im Original | Falsche Typsummen im Original |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| AAA | 663 | 41 | 7 | 90 | 15 | 2 | 9 |
| BAA | 820 | 20 | 26 | 41 | 36 | 1 | 1 |
| CAA | 407 | 20 | 4 | 8 | 14 | 1 | 1 |

AL stimmt auf allen drei Blättern mit den Namensendungen überein. Je ein BV trägt zusätzlich eine BI-Markierung in Z. In AAA fehlt eine TL-Markierung in AK. Die Excel-Summen erfassen in AAA teilweise nur einen Teil der Zeilen. Der Export zählt alle Objekte, darunter 245 AV in AAA. Die vier Hardware-Summen stimmen je Blatt auf beiden Seiten. Die unabhängige Prüfung des Exports liefert keine Zählerbefunde.

Bei ungültigen HW-Einzelwerten sperrt die Vorschau die Übernahme der Datei bis zur Korrektur. Der Wertebereich pro Zelle reicht technisch bis 32 767. Leere Felder und «-» stehen für null Punkte. Abweichende Summen und Markierungen erscheinen als Warnungen.

## Damals offene Entscheide für MTE

| Kategorie und Anzahl | Behandlung und offene Prüfung |
| --- | --- |
| typeMarker 4, typeTotal 11 | Korrektur gemäss FA-553 beibehalten. MTE soll die Abweichungen zur Vorlage bei T-03 bestätigen. |
| b4 104 | Bereichssuche gegen globale Suche gemäss [B4-Abgleich](b4-abgleich.md) entscheiden (#124). |
| state 15 | Reihenfolge und Referenz gemäss [B2-Abgleich](b2-abgleich.md) entscheiden (#125). |
| identity 10, duplicate 2 | Sechs fehlende und vier neue Zeilen enthalten auch beide Seiten der zwei mehrdeutigen Gerätenamen. Dubletten bereinigen, Anlagecode und R01/R02 klären (#122, #124). Erst danach L, N, AU und AV der betroffenen Zeilen prüfen. |
| timestamp 64, author 64 | Je 63 Anlagenköpfe und ein Blattkopf. MTE entscheidet über die Übernahme historischer Kopfwerte. Bei eindeutig zugeordneten Objekt- und Gerätezeilen stimmen AU und AV. |
| plantBlock 38, plantName 2 | Wiederholte Anlagenblöcke werden zusammengeführt. Ersten Namen aus R17 beim Einlesen berücksichtigen. Vorrang von Stammdaten und Erhalt wiederholter Blöcke klären. |
| unnamed 11 | Trennzeilen mit Änderungsangaben ohne Namen. Zuordnung oder Verzicht auf diese Historie bestätigen. |
| edgeWhitespace 11, descriptionLength 4 | Drei Überschriften und vier Paare C/S mit Randabständen. Auswirkungen auf T für vier Objekte prüfen und Umgang mit Randabständen entscheiden (#123). |
| deviceLabel 6 | L und M der jeweils ersten Gerätezeile enthalten Vorlagenbeschriftungen. Position bei geänderter Sortierung klären. |
| header 7, revisionDate 3, heading 6 | Hinweise in C6, D3 und H1, Excel-Nullwert in I1 und Tastenkürzel in AU12/AV13 prüfen. Keine funktionslosen Makrohinweise zusagen. |

AT hat keine verbleibende Wertabweichung. Bei Analogobjekten werden bekannte Einzelangaben wie °C, %, lux oder m3/h als Einheit erkannt. Unbekannte Zeichenfolgen und Bereiche bleiben als Bemerkung erhalten. Das gilt auch für deren Randabstände.

## Nachweis nach einem Entscheid

1. Pro Kategorie die betroffenen Zeilen über den lokalen Bericht ermitteln. Keine Originaldaten auf GitHub hinterlegen.
2. Entscheid mit Regel, Zuständigkeit und Datum im zugehörigen Issue festhalten. Für jede freigegebene Regel einen anonymisierten Test ergänzen.
3. Zähler und AT in `packages/domain/tests/b5.test.ts`, die Übernahmesperre in `apps/api/tests/imports/b5-import.test.ts` und Identität sowie Zellvergleich in `apps/api/tests/imports/b5-comparison.test.ts` erneut prüfen.
4. Den lokalen Lauf wiederholen. Derzeit zählt der Test alle Befunde einschliesslich korrigierter Vorlagenfehler. Die Einordnung allein schaltet keine Differenz frei.

## Beilagen und Excel-Prüfung zu #127

**Historischer Lauf vor der Referenzausgabe.** Am 14.12.2026 den Stand `edca572` mit der unveränderten Referenz, der Anlagedatenbank und Master V2.2.3 als Testkatalog `T-03` geprüft. Der isolierte Lauf verwendet die Namensauswahl aus dem Entwicklungstest. Keine manuelle Korrektur zwischen Import und Export. 1890 Objekte übernommen, keines übersprungen. AAA 663, BAA 820 und CAA 407. Der Controller-Vergleich B–BG meldet weiterhin die oben aufgeschlüsselten 362 Befunde. Der damalige T-02-Vergleich berücksichtigte die doppelte Quellzeile noch nicht.

| Prüfung | Ergebnis |
| --- | --- |
| B2 | Je 571 Verweise. Ein ungültiger Eintrag im Original, keiner im Export. Die 15 Befunde zu den Zuständen im Controller-Vergleich bleiben offen (#125). |
| B3 | 14 verwendete Meldeklassen einschliesslich NC-Adressen geprüft. Name und Kategorie stimmen nach Auflösung der Zeilenumbrüche überein. Geprüft ist die erste Namenszeile gemäss Katalogimport. |
| B4 | 18 verwendete Anlageteile stimmen überein. Von 38 Apparatekürzeln haben 36 eine eindeutige, übereinstimmende Bezeichnung. Bei einem weicht der Text ab, bei einem weiteren stehen drei Bezeichnungen im Original einer im Export gegenüber. |
| B4-Bereiche | Für die Geräte der Referenz keine abweichenden Bereichsgrenzen zwischen eingebetteter Hierarchie, Master und Export. Die unterschiedliche Interpretation der globalen Suche in Excel bleibt offen (#124). |
| Excel | Genau den geprüften XLSX-Export lokal schreibgeschützt in Microsoft Excel 16.0 geöffnet und ohne Speichern geschlossen. Sieben Blätter lesbar, davon drei Controller mit jeweils 58 Spalten. Keine Formeln in den verwendeten Bereichen und kein VBA-Projekt. Dies prüft die technische Lesbarkeit. Die fachliche Sichtprüfung im Pilot bleibt offen. |

Die zwei Befunde zu den Bezeichnungen zählen separat zu den 362 Controller-Befunden. MTE muss die verbindlichen Bezeichnungen und den Umgang mit mehreren Texten pro Kürzel klären. Dazu intern `appendices.apparatus.differences` prüfen. Nach den Entscheiden zu #121–#126 den [gesamten Lauf](../README.md#b5-rückvergleich-t-03) wiederholen und die Nachweise in #97 und #98 aktualisieren.
