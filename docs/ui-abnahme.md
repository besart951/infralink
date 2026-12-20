# Bedienprüfung InfraLink

20.12.2026 · Arbeitsstand für #128 · Windows, Chromium und PostgreSQL 18. Der Integrationszweig bündelt die bestehenden Änderungszweige. Abnahmen mit Fachentscheid bleiben offen. Im Repository liegen weder die Excel-Dateien noch das lokale Vergleichsprotokoll mit Zellinhalten.

## Bedienung am Referenzschrank 228 1111 00

| Issue | Ablauf und Rückprüfung | Ergebnis |
| --- | --- | --- |
| #193 | Entwicklung mit lokalem Testkonto starten. Fremde Herkunft, Host, Weiterleitung und Produktionskonfiguration über API-Tests prüfen. | Die lokale Anmeldung benötigt beide Schalter und eine Einladung. Reguläre Anmeldung über /anmelden. |
| #194, #195, #197 | 2111 in BAA im Explorer mit Enter wählen. Beide Links in der Schrankübersicht öffnen, Browser-Zurück und Direktlink prüfen. | BAA zeigt 149 Geräte und 751 Objekte, CAA 70 und 373. Die Anlage zählt insgesamt 219 Geräte. Filter, Pfad und Titel folgen der Auswahl. |
| #196, #200–#203 | T-04 mit Vorauswahl, Abbruch vor erster Eingabe, R03, Vtl, Vorschlag 32, Position 00 und optionaler Freigabe. Anlegen, suchen, öffnen und das Testgerät wieder entfernen. | R03 1-146 erscheint einmal. 00 sperrt die Übernahme mit einem deutschen Feldfehler. AO01 ohne NC, TL01 mit 192 und BO01 mit 98. BAA wechselt von 149 auf 150 und zurück. |
| #198, #199 | T-05 in AAA, Anlage 4211, B4-Antrag öffnen und zurückkehren. | Keine freigegebenen Anlageteile in der geprüften Version. Der Antrag übernimmt 4211. Es wurde keine Freigabe erteilt. |
| #204 | Gefilterte Objekte bei 1280 und 768 Pixeln horizontal und vertikal scrollen. Danach mit Tab in die Tabelle wechseln. | Kopfzeile und Objektname bleiben verankert. Die Mitte des fokussierten Schalters liegt in beiden Fällen auf dem Schalter. |
| #205 | Projektliste mit geöffneten Seitenleisten bei 1440 und 1280 sowie bei 768 Pixeln. | Versionsname vollständig über dem Auswahlfeld. Bei 1280 Pixeln wächst die Auswahl von 45,5 auf rund 195 Pixel. Die Zeilenaktionen liegen im sichtbaren Bereich. |
| #206, #207 | Projekte, Schrank, BAA, Zurück und CAA wechseln. Dialog- und Tabellenbegriffe abgleichen. | Der Titel nennt Bereich, Schrank, Controller und gegebenenfalls Anlage. BACnet Object Name und Description bleiben erhalten. |
| #133 | Offene Abweichungen in BAA prüfen. | 488 Objektabweichungen und 26 Varianten ergeben 514 offene Abweichungen. |
| #141, #137, #174 | Zwei getrennte Browserprofile am selben Objekt. Text ändern, Rückgängig, Wiederholen, speichern und aus der zweiten Sitzung zurückändern. | Die zweite Sitzung zeigt den Bearbeiter und bleibt bis zur Freigabe lesend. Beide Textänderungen erscheinen live. Bei hart beendetem API-Prozess blieb eine Sperre bis zum Ablauf bestehen. ADR 0004 erklärt die Bindung an die erste Verbindung. |
| #131, #136 | 2500 UUIDs per HTTP an die Versionsprüfung senden. Fremde Meldeklasse an NC007 und Exponentialschreibweise prüfen. | Die API meldet bei unbekannten Objekten einen Versionskonflikt. Eine falsche NC-Zuordnung wird abgelehnt. Kein Nachweis eines vollständigen Schreibvorgangs mit 20'000 Objekten. |

## Web Guidance

Geprüft wurden native Dialoge mit sichtbaren Aktionen auch bei langer Vorschau, per Tastatur erreichbare Tabellen, Feldfehler mit aria-describedby, lesbare Auswahllisten und Systemfarben in Hell und Dunkel. Der Bediencheck ersetzt weder einen vollständigen WCAG-Audit noch die Prüfung mit Screenreader und den übrigen Zielbrowsern.

## Messungen zu #139, #140 und #150

Windows, Node 24.20.0, Vite+ 1.9.0 und Docker 29.8.0. Auf dem Stand von #148 liefen die Formatprüfung und der Abgleich des generierten Clients mit LF. Zwei isolierte T-11-Läufe bestanden jeweils alle sechs Tests. Die Zeiten stammen aus den Messpunkten im Test, in Sekunden.

| Lauf auf #148 | Import | Export | Befund |
| --- | ---: | ---: | --- |
| Gesamtlauf 1 | 18,300 | 0,650 | 516 von 516 |
| Gesamtlauf 2 | 42,854 | 0,978 | 516 von 516 |
| Gesamtlauf 3 | 36,644 | 3,747 | 515 von 516. Ein separater NFA-102-Abruf dauerte 1374 ms. |
| T-11 isoliert 1 | 28,146 | 0,873 | 6 von 6 |
| T-11 isoliert 2 | 27,789 | 1,024 | 6 von 6 |

Im integrierten Gesamtlauf lag die längste der sieben gemessenen Feldgeräteabfragen bei 836,4 ms, die längste der fünf T-11-Listenabfragen bei 483,1 ms. Die Grenze von 1000 ms bleibt unverändert. Wiederholung und Methodik stehen in [NFA-102](nfa-102.md).

## Referenzvergleich vom 20.12.2026 und offene Fachentscheide

- **#208, T-01.** Die Anlagedatenbank und die B5-Anlageblöcke liefern dieselben 21 Anlagen. Das alte Testbeispiel enthielt 18 Anlagen mit abweichenden Codes. Der Test prüft jetzt die vollständige Codeliste vor und nach B5 und nach dem Wiederimport.
- **#124, T-02.** In der Vorschau 34 B4-Zeilen für 33 Geräte, 23 Kombinationen und separat ein fehlender Anlagecode. Im Filter «abweichend» sind die zwei Namenskonflikte schreibgeschützt. Tastaturprüfung im Browser bei 1440 und 390 Pixel Breite. Nach «Übernehmen» 0 neue und 0 abgeglichene Datensätze, weiterhin 355 Geräte und 1’890 Objekte. Siehe [B4-Abgleich](b4-abgleich.md).
- **#127, T-03.** Beide Browserdownloads mit der Originaldatei geprüft. 362 Rohbefunde im Arbeitsstand und 23 in der Referenzausgabe. Die 17 Quellzeilen belegen alle 23 Meldungen. Für ein mehrdeutiges Apparatekürzel bleiben die drei ursprünglichen Bezeichnungen dokumentiert. [Restvergleich](b5-restvergleich.md) und [Durchführung](../README.md#b5-rückvergleich-t-03).
- **#142–#147.** [Vier CSV-Tabellen je Controller](gms-abnahme.md) als Prüfausgabe. [XLSX genügt](makro-abnahme.md). Die lokalen Rollen haben den [Pilot](pilotprotokoll.md) bis zur zweiten Revision durchgespielt. Die produktive Umstellung bleibt aus.

## Bedienprüfung vor dem Zusammenführen

Die Controlleransicht zeigte bei 390 Pixeln die Einreichung nur teilweise und auch bei 1’440 Pixeln abgeschnittene Typzähler. Nach der Korrektur hatten alle 16 geprüften Aktionen und Zähler bei 320, 390, 768, 1’280 und 1’440 Pixeln Platz. Die Touchprobe in Chrome ergab bei 390 Pixeln 44 Pixel hohe Schalter. Im EDE-Dialog fokussierte Enter zuerst «Abbrechen», Escape gab den Fokus zurück. Mit Tab und Enter liessen sich die ZIP-Dateien für AAA, BAA und CAA herunterladen.

In der Ausführung führten das getrennte Laden von Details und Liste sowie der zeitversetzte Kommentarabruf zu zwei reproduzierbaren Anzeigeproblemen. Die [lokale Pilotprobe](pilotprotokoll.md) dokumentiert die Nachtests mit verzögerter Antwort, die Vorschau für Alarmgrenzen und die Kontrolle der Revisionsdownloads.

## Gebauter Stand vom 20.12.2026 · FA-103, FA-551, FA-552, FA-554, NFA-102

- Eigenes Chrome-Profil ohne Cookies. In der Entwicklung startete genau ein lokaler Anmeldeversuch. Ein absichtlich fehlgeschlagener Versuch führte zur normalen Anmeldung. Das Produktiv-Bundle zeigte ohne Sitzung die Anmeldung ohne lokalen Anmeldeversuch. Die für die Entwicklung generierte Schnittstelle ist in der normalen API deaktiviert.
- Die sechs Fachseiten werden mit [lazyRouteComponent](https://tanstack.com/router/latest/docs/api/router/lazyRouteComponentFunction) beim Aufruf geladen. Im gleichen Vite-Build betrug die Summe des Einstiegsskripts und aller in HTML vorgeladenen JS-Module vorher 647,52 kB und danach 422,29 kB. Mit gzip waren es 194,55 und 137,02 kB. Browserabhängige Polyfills und erst beim Navigieren benötigte Seiten sind in beiden Angaben ausgenommen. Das ist ein Grössenvergleich, keine Zeitmessung.
- Mit gültiger Sitzung jeweils per Link und erneutem Laden Struktur, Projekte, Kataloge und Firmenverwaltung geöffnet. Titel und aktives Seitenmodul stimmten jeweils überein. Schrank 228 1111 00 direkt neu geladen, Anlage 2111 bei BAA per Enter geöffnet. Controller BAA ohne Filter mit 165 Geräten, mit Anlage 2111 und Suchtext R03Vtl14 auch nach Neuladen vier Treffer, korrekter Titel, kein horizontaler Seitenüberlauf bei 1366 × 768.
- #173, #174. AV01 mit Enter geöffnet, Text bearbeitet, auf «Vtl» verkürzt. 52 Treffer und passender Suchtext in der URL, kein Verwerfendialog. Wechsel zu CAA löste den Schutzdialog aus. Nach «Weiter bearbeiten» blieb die Eingabe unverändert. Der zusätzliche Filter AV ergab fünf Treffer. Das bewusste Verwerfen leerte den Entwurf und gab die Sperre frei.
- #178, #179, #204 und PR-14. In BAA mit Typ NC das Objekt NC007 per Enter geöffnet, Meldeklasse 8 eingetragen und Strg+S gedrückt. Der Fehler verlangte 7 oder eine leere Angabe. Kein PUT. Bei 390, 768, 1366 und 1920 Pixeln blieben Breite und Zeilenhöhe erhalten. Der vertikale Versatz lag unter 0,7 Pixel. Die Korrektur auf 7 entfernte Fehler und Meldung. Bei 390, 768 und 1366 Pixeln in Hell und Dunkel je fünf Fokusschritte geprüft. Die fixierte Namensspalte blieb deckend und verdeckte kein fokussiertes Feld.
- Browserprüfungen mit synthetischen Daten wiederholt. [Tabellenmasse](review-178/README.md), [Kontrast und Korrekturen](review-179/README.md), [Gerätenamen](review-180/README.md), [Erläuterungen](review-181/README.md) und [Sitzungsgrenzen](review-182/README.md) bestanden. Das [Mehrbenutzerprotokoll](mehrbenutzerpruefung.md) ergänzt die Prüfung verzögerter Schreibzugriffe gegen die lokale API.

## T-04 und T-06 vom 21.12.2026 · FA-501, FA-502, PR-01

Auf der lokalen Kopie von 228 1111 00 in Chrome mit echter API geprüft. In BAA bei 2111, R03 und Vtl schlug der Dialog Position 32 und B015_228_2111_BAA_R03Vtl32_AO01 vor. Das temporäre Gerät entstand mit HTTP 201 und zwei Objekten. Die Liste wuchs von 165 auf 166 Geräte.

Erneutes Anlegen mit Position 32 wurde mit HTTP 409 abgewiesen. Die API benennt das vorhandene Feldgerät und meldet die Position als Fehlerziel. Der Fokus kehrte zum Feld zurück. Nur die Position war als ungültig markiert. Der Name war sichtbar, die Vorschau blieb erhalten. Nach Korrektur auf 33 verschwand die Meldung und «Anlegen» war wieder erreichbar. Bei 320 und 1440 Pixeln geprüft, zusätzlich mit der vorhandenen Position 14 bei 320, 390, 768 und 1440 Pixeln. Kein Überlauf im Dialog. Nach dem Neuladen weiterhin 166 Geräte und genau ein AO01 beim Testgerät. Nur das temporäre Gerät entfernt, danach wieder 165 Geräte. Die Referenzdateien blieben unverändert.
