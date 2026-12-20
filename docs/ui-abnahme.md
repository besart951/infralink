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

## Referenzvergleich und offene Fachentscheide

- **#208, T-01.** Die lokale Anlagedatenbank liefert 21 Anlagen vor B5. Nach B5 und nach erneutem Import stehen exakt dieselben 21 Codes im Schrank. Keine zusätzlichen Codes durch B5. Der synthetische Test mit 18 Anlagen und die lokale Datei unterscheiden sich auch in der Zusammensetzung. Die Datei enthält zusätzlich 1721–1729, 1731 und 1741. Nur die Testdaten enthalten 2112, 2113, 4212, 4511, 4512, 5411, 5412 und 5711. Die Sollzahl bleibt bis zur Klärung unverändert.
- **#124, T-02.** 33 Geräte mit unbekannter Kombination und ein weiteres ohne Anlagecode ergeben 34 Meldungen. T-02 verlangt 34 unbekannte Kombinationen auf Geräteebene. Die 23 Gruppen bleiben nachvollziehbar. Siehe [B4-Abgleich](b4-abgleich.md).
- **#127, T-03.** Die gesonderte Prüfung mit den Originaldateien ist rot. 1890 Objekte übernommen. 362 Befunde im Arbeitsstand, 23 in der separaten Referenzausgabe. Für die nicht paarbaren Zeilen enthält das erste Blatt die Herkunft. Eine mehrdeutige Apparatebezeichnung bleibt separat offen. [Restvergleich](b5-restvergleich.md) und [Durchführung](../README.md#b5-rückvergleich-t-03).
- **#142–#147.** Die Entscheidung über Ziel-GMS, Makros, Pilot und Excel-Ablösung braucht reale Nachweise und die fachliche Freigabe. [GMS-Abnahme](gms-abnahme.md), [Makros](makro-abnahme.md) und [Pilotprotokoll](pilotprotokoll.md).
