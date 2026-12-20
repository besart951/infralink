# Braucht der Umstieg Makros? OP-03 · #144

**Entscheid vom 20.12.2026.** XLSX genügt für die Übergabe. Planer, Unternehmer und MTE bearbeiten in InfraLink. Für den Änderungsnachweis gelten die beim Speichern gesetzten Stempel gemäss FA-106. Damit entfällt #86. Der unten dokumentierte VBA-Bestand dient der Nachvollziehbarkeit. Eine Befragung einzelner Rollen wird damit nicht behauptet. Eine exportierte Datei aktualisiert Änderungsnachweise bei lokalen Eingaben nicht. Wer ausschliesslich in InfraLink erfasst und XLSX nur liest, kann den folgenden Vergleich ohne Makros durchführen.

## Was in den Dateien steckt

Statische Prüfung der B5-Mastervorlage V2.2.3 und der fertigen Referenzliste aus Kapitel 8, ohne VBA auszuführen. Je Datei die VBA-Prozeduren inventarisieren, Blatt-Codenamen aus dem XLSM-Paket mit den Modulen abgleichen und Ereignisnamen, überwachte Bereiche und Schreibziele vergleichen. Ergebnis für Master und Referenz sind 10 von 12 bzw. 8 von 9 Prozeduren mit passender Blattbindung für `Worksheet_Change`. Keine Schaltflächenzuweisung in den geprüften Zeichnungen gefunden. Das belegt weder aktivierte Makros noch tatsächliche Nutzung oder Zuständigkeit.

Die gebundenen Ereignisse schreiben bei Änderungen im angegebenen Bereich Zeit und Windows-Benutzer in die betroffenen Zeilen. Die Rollen sind **Gesprächspartner zur Prüfung**. Jede Nutzung ist noch offen. Bereiche gelten für beide Dateien, soweit nicht anders vermerkt.

| Blatt / Vorgang | Eingabe → Zeit / Benutzer | Rolle zur Klärung | Entsprechung oder Lücke im MVP |
| --- | --- | --- | --- |
| Controller AAA und BAA | A:AT → AU/AV | Planer, Unternehmer | FA-106 für gespeicherte Geräte und Objekte. Kein allgemeiner Stempel für Kopf- oder Freitextzeilen. |
| Controller CAA | A:AT → AU/AV nur im Master zugeordnet | Planer, Unternehmer | Gleicher Exportpfad. In der Referenz fehlt die Zuordnung trotz vorhandener Stempel. Herkunft offen. |
| Definition AT Funktionen | A:AT → AU/AV | MTE | Vorlagen der gebundenen Katalogversion, ohne gleichwertige Zeilenstempel. |
| B2 Zustandstexte | A:R → T/U | MTE | Nachschlagetabelle ohne diese Stempel. |
| B3 Meldeklassen | A:L → M/N | MTE | Nachschlagetabelle ohne diese Stempel. |
| B4 Bezeichnung | A:G → H/I | MTE | Nachschlagetabelle ohne diese Stempel. |
| Abgleich Hierarchie B4 | A:I → J/K | Planer, MTE | PR-06 prüft Kombinationen. Kein separates Abgleichblatt mit Änderungshistorie. |
| BACnet-Objekte | Master A:EE → EF/EG, Referenz A:AN → AO/AP | MTE, Unternehmer | Kein entsprechendes separates Exportblatt. Benötigte Variante klären. |
| DP-Konzept | Nur Master A:AT → Y/Z | Planer, MTE | Kein entsprechendes Exportblatt. Ziele liegen im überwachten Bereich. |

Zwei weitere Kandidaten getrennt abfragen. Im Master hat die Hilfe einen abweichenden Ereignisnamen (`sWorksheet_Change`, A:AN → AO/AP). In beiden Dateien enthält ein Standardmodul eine Datumsfunktion für einzelne Eingaben und Löschungen in X mit Ziel Y. Dafür ist keine automatische Blattbindung belegt. MTE nach Hilfe, Planer und Unternehmer nach X/Y und manuellem Aufruf fragen. Für beide fehlt ein entsprechender Automatismus im XLSX. Keine der beiden Funktionen ohne Nutzungsnachweis zur Anforderung machen.

## Vergleich mit InfraLink

- [B5-Abbildung](../packages/domain/src/b5.ts) liest und schreibt AU/AV für Geräte und Objekte und definiert die einfachen Beilagen. Die [Arbeitsmappe](../apps/api/src/exports/workbook.ts) gibt Zeiten in Zürcher Ortszeit aus. Ein Kontokürzel bzw. der Teil vor dem @ gemäss FA-106 kann vom Windows-Namen abweichen. Der [Änderungsstempel](../apps/api/src/db/change-stamp.ts) begrenzt den Wert auf 32 Zeichen. Gleiche Präfixe können die Zuordnung mehrdeutig machen.
- Die [Exporttests](../apps/api/tests/exports/exports.test.ts) prüfen Blattliste, AV und Sammeländerung. Sie belegen keine Excel-Ereignisse. Für die folgenden Pilotfälle nur synthetische Daten verwenden und Ergebnisse je Rolle getrennt festhalten.

1. Ein unverändertes Objekt mit bekanntem Altstempel importieren und exportieren. AU als Zeitwert und AV vergleichen. Zusätzlich Zeilen ohne Stempel, nur mit AU und nur mit AV prüfen. Der [Import](../apps/api/src/imports/b5-import.service.ts) übernimmt ohne AU keinen Stempel. Dadurch kann ein alleinstehendes AV verloren gehen. Mit MTE klären, ob solche Altwerte erhalten bleiben müssen. Fehlende Werte nicht als Nachweis einer Bearbeitung interpretieren.
2. Mit Testkürzel ein Objekt ändern, speichern und erneut exportieren. AU gegen Speicherzeit in Zürich und AV gegen Kürzel prüfen. Mit zweitem Testkonto ohne Kürzel wiederholen. Zwei Testkonten mit identischen ersten 32 Zeichen vergleichen und mit MTE klären, ob AV eindeutig sein muss. Bei Sammeländerung eine unveränderte Kontrollzeile mitführen und beide Stempel vergleichen.
3. XLSX-Kopie lokal ändern, mehrere Zeilen einfügen und wieder öffnen. Festhalten, für welche Zeilen ein neuer Stempel fachlich erwartet wird und wer diese Datei weiterverwendet. Denselben Auftrag im Web mit erneutem Export durchführen. Prüfen, ob der Empfänger damit arbeiten kann.
4. Für jede benötigte Beilage und jedes Hilfsblatt einen konkreten Arbeitsauftrag durchspielen. Festhalten, ob Nachschlagen reicht oder eigene Änderungen samt personenbezogenem Nachweis weitergegeben werden müssen. Auch externe Empfänger ohne Webzugang einbeziehen.

## Bei künftig geändertem Bedarf

Je Tabellenzeile und Zusatzkandidat **pro Rolle** eine Zeile anlegen, auch bei bestätigter Nichtnutzung. Keine Originaldateien, Namen oder Zellinhalte anhängen.

| Vorgang / Variante | Rolle | Nutzung und Häufigkeit | Auslöser und Empfänger | Testfall, Version, Ergebnis | Ersatz akzeptiert? | Restlücke und Auswirkung auf Umstieg | Folgeissue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| offen | offen | offen | offen | offen | offen | offen | offen |

- [ ] Planer, Unternehmer und MTE haben Nutzung und benötigte Identität je Vorgang bestätigt. Abweichende Varianten und fehlende Zuordnungen sind geklärt.
- [ ] MTE hat je Lücke entschieden, ob sie den Umstieg blockiert, später behoben werden kann oder entfällt. Für jeden Blocker sind Zuständigkeit, Folgeissue und erneute Abnahme erfasst.
- [ ] MTE hat den Entscheid mit Datum, Rolle, geprüfter Version und anonymisiertem Nachweis in #144 dokumentiert. Optionen sind XLSX ausreichend, XLSX nach Web-Anpassung ausreichend oder XLSM-Prüfung in #86 erforderlich. Im letzten Fall zuerst Aufwand, Makrofreigabe und Kompatibilität der Blattvarianten klären.

Bei geändertem Bedarf den Entscheid erneut öffnen und Blocker ins Pilotprotokoll (#145–#147) übernehmen. Der bisherige Entscheid betrifft nur das Makropaket. B5-Vergleich (#127) und GMS-Abnahme (#142 und #143) bleiben eigenständig.
