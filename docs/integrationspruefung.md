# Integrationsprüfung für InfraLink

Stand 21.12.2026, Windows und Chrome 159 mit lokaler API und PostgreSQL 18. Die Integration enthält die 37 vorangehenden PR-Stände bis #216. Die Git-Referenzen aller 37 waren Vorfahren des geprüften Zweigs. Die [CI](../.github/workflows/ci.yml) läuft auf Linux. Ein Merge löst keine Produktivumstellung aus.

**Entscheid für den Umstieg** · Die Anlagedatenbank bleibt führend. Die Excel-Kontrollkopie bleibt bis zur fachlichen Abnahme erhalten. XLSX genügt für die Übergabe. Die EDE-Dateien sind als Prüfausgabe gekennzeichnet. Es gibt keine Freigabe des Ziel-GMS und keinen Nachweis über einen produktiven FZAG-Betrieb.

## Verifizierung nach Kapitel 8.1

Die CI verwendet Testfälle aus der Struktur von 228 1111 00 und synthetische Lastdaten. Lokale Referenzdateien, Excel, das Ziel-GMS und eine reale Pilotorganisation sind keine CI-Voraussetzungen. Die Spalte «Geprüft» unterscheidet diese Nachweise.

| Test | Automatischer Test | Geprüft |
| --- | --- | --- |
| T-01 | [Anlagedatenbank](../apps/api/tests/structure/plant-database-import.test.ts) | 228, B15, Raum 1-125, Konflikte und Wiederholung. In beiden Originaldateien dieselben 21 Anlagen. |
| T-02 | [B5-Import](../apps/api/tests/imports/b5-import.test.ts) und [B4](b4-abgleich.md) | 663 + 820 + 407 Objekte. 34 unbekannte Quellzeilen für 33 Geräte, 23 Kombinationen und separat ein fehlender Anlagecode. |
| T-03 | [Vergleich](../apps/api/tests/imports/b5-comparison.test.ts), [Herkunft](../packages/domain/tests/b5-reference.test.ts) | B–BG und Beilagen, doppelte und fehlende Namen, typisierte Quellzeilen, unveränderte Stempel. Lokales [Excel-Protokoll](b5-restvergleich.md). |
| T-04 | [Positionsvorschlag](../packages/domain/tests/numbering.test.ts), [Anlegen](../apps/api/tests/devices/field-devices.test.ts) | In BAA, 2111, R03 wurde Position 32 vorgeschlagen. AO01 im Browser nach dem Speichern erneut gelesen. |
| T-05 | [Katalog](../apps/api/tests/catalog/catalog.test.ts), [Dialog](../apps/web/src/pages/controller/CreateDeviceDialog.test.tsx) | Anl + Sol in 4211 gesperrt. Antrag und neue Version im Test. Im Referenzprojekt keine Ausnahme eingetragen. |
| T-06 | [API](../apps/api/tests/devices/field-devices.test.ts), [PR-01](../packages/domain/tests/rules.test.ts) | Duplikat abgewiesen, erstes Gerät unverändert. [Positionsfehler](ui-abnahme.md) mit Name, Fokus und Korrektur in Chrome. |
| T-07 | [Rechte](../packages/domain/tests/workflow.test.ts), [Änderungsumfang](../packages/domain/tests/field-device.test.ts) | Phase 5 mit gesperrter Planung. Die API erlaubt Planungstexte in Phase 3 auch mit unverändert mitgesendeter Spezifikation. Echte Änderungen der Spezifikation bleiben geschützt. |
| T-08 | [Prüfung](../apps/api/tests/review/review.test.ts) | Offene Platzhalter verhindern die Einreichung. Korrektur beider Alarmgrenzen in der [Pilotprobe](pilotprotokoll.md). |
| T-09 | [Katalog](../apps/api/tests/catalog/catalog.test.ts) und [Vorlagenabweichungen](../packages/domain/tests/deviation.test.ts) | Neue Vorlagenversion und Diff. Bestehende Objekte bleiben bis zur Übernahme erhalten. |
| T-10 | [Mandantengrenzen](../apps/api/tests/db/tenancy.test.ts), [Exporte](../apps/api/tests/exports/exports.test.ts) | PostgreSQL-RLS, abweichender Mandant, direkte API-Aufrufe und B5-Herkunft. |
| T-11 | [Lasttest](../apps/api/tests/load/t11-load.test.ts) | Über 100'000 Objekte und 150 Controller. Listen, Anlegen, B5-Import und -Export, Sperranzeige. [Messungen und Streuung](nfa-102.md). |
| T-12 | [EDE](../packages/domain/tests/ede.test.ts) und [Vergleich](../apps/api/tests/exports/t12-compare.test.ts) | Vier CSV-Dateien je Controller. Lokal Exporte aller drei Controller geprüft. [Import durch den Integrator](gms-abnahme.md) bleibt offen. |
| T-13 | [Sperre](../apps/api/tests/realtime/realtime.test.ts), [Verbindung](../apps/web/src/realtime/live-connection.test.ts) | Sperre nach Fokus, Ablehnung fremder Schreibzugriffe und Freigabe. Zeitablauf auch in Chrome beobachtet. |
| T-14 | [Sichtbarkeit](../apps/api/tests/realtime/realtime.test.ts) | Änderung ohne Neuladen, Wiederverbindung und Rechte einer dritten Sitzung. Kein erneuter Fokus beim verspäteten Detail. |
| T-15 | [Entwurf](../apps/web/src/drafts/use-list-draft.test.ts) und [Konflikt](../apps/web/src/pages/controller/DeviceList.test.tsx) | [Beide Entscheidungen](mehrbenutzerpruefung.md) und erneuter Schreibzugriff mit aktueller Version. |
| T-16 | [Projektvorlage](../apps/api/tests/project-templates/project-templates.test.ts) | Variante 2 ohne AV01, anderes Projekt unverändert und einmalige Bestätigung. In der lokalen Probe war die nächste freie Variante 7. |

## Lokaler Nachtest am 21.12.2026

Geprüfter Anwendungsstand `27aa9d3`. `vp run ready` war erfolgreich. Geprüft wurden Format, Lint, Typen, 718 Tests in 77 Dateien, Architekturgrenzen, Knip und die Builds. Der separate Lauf mit den lokalen Originaldateien und den zwei XLSX-Downloads bestand alle 14 Tests. Die Referenzausgabe lieferte 23 direkte Unterschiede bei 17 vollständig belegten Quellzeilen. Keine Quellzeile blieb ungeklärt.

- Bei mehr als 20'000 Objekten im Controller mass T-11 159 ms für die ersten 500 Objekte, 65,9 ms für die Suche und 336 ms für die Feldgeräteliste. Im separaten Test mit genau 20'000 Objekten benötigte die Feldgeräteliste 480,1 ms. Die Einzelmessungen erfassen die HTTP-Antwort bis zum Testclient.
- Bei T-13 bis T-15 dauerte es nach dem Fokus 242 und 295 ms, bis die andere Sitzung die Sperre anzeigte. Beide Entscheidungen nach einem Konflikt und die nächste Änderung durch die Planung gelangen. Der Nachtest umfasst den korrigierten Vergleich unveränderter Spezifikationen, den Fokus bei verzögertem Nachladen und das Entfernen veralteter Meldungen.
- Die lokale Docker-Probe prüfte HTTPS, erneute Migration, das Fehlen der Entwicklungsanmeldung und zwei Wiederherstellungen mit je zwei Sekunden Laufzeit in der Testumgebung. Eine fehlende Tabelle wurde erkannt. Nach unterbrochenem Mailversand kamen genau ein Alarm und eine Entwarnung im lokalen Postfach an. Das belegt den Ablauf mit Testdaten. Die Wiederanlaufzeit des produktiven Systems muss dort gemessen werden.

## Zuordnung der Issues

| Bereich | Nachweise und Grenze |
| --- | --- |
| #120–#127, #208, #210–#214 | [T-01 bis T-03](b5-restvergleich.md), [B2](b2-abgleich.md), [B4](b4-abgleich.md) und [ADR 0008](adr/0008-b5-referenzausgabe.md). Die Arbeitsausgabe prüft den aktuellen Stand. Die ausdrücklich bezeichnete Referenzausgabe erhält unveränderte Originalwerte und weist die Herkunft getrennter Namen nach. |
| #128–#138, #141 | [Bedienprüfung](ui-abnahme.md), [Tastatur](tastaturpruefung.md), [Mehrbenutzerbetrieb](mehrbenutzerpruefung.md), [Arbeitsfläche](review-132/README.md), [Excel-Einfügen](review-136/README.md), [Rückgängig](review-137/README.md) und [persönliche Ansichten](review-138/README.md). |
| #173–#182 | [Filter](review-173/filter.png), [Verwerfen](review-174/discard.png), [Dialoge](review-175/confirm.png), [Objekttexte](review-176/object-texts.png), [BMK und GMS](review-177/object-fields.png), [Fehlerpositionen](review-178/README.md), [Kontrast](review-179/README.md), [Namen](review-180/README.md), [Kennzeichen](review-181/README.md), [aktueller Tab](review-182/README.md). Keine dauerhafte Browserkopie. |
| #193–#207 | [Prüfung am Referenzschrank](ui-abnahme.md), [Anmeldetests](../apps/api/tests/auth/auth-flow.test.ts), [T-04 bis T-06](../apps/web/src/pages/controller/CreateDeviceDialog.test.tsx). Die produktiv konfigurierte API enthält keine lokale Anmelderoute. |
| #97, #139, #140, #150 | Verifizierungsmatrix oben. [Laufzeiten](nfa-102.md), [Zeilenenden und Wiederholungen](ui-abnahme.md), [LF im Checkout](../.gitattributes). Die automatisierte Seite von T-12 ist vom tatsächlichen Import getrennt. |
| #86, #144 | [VBA-Inventar und Entscheid](makro-abnahme.md). Bearbeitung und Stempel in InfraLink. Die optionale XLSM-Funktion entfällt. |
| #82, #88, #142, #143 | [EDE-Prüfausgabe](gms-abnahme.md) vorhanden. Der Integrator muss Spezifikation und fehlerfreien Import von AAA bestätigen. Diese Abnahmen bleiben offen. |
| #92–#94, #96 | [Lokaler Betrieb](betrieb.md) und [ADR 0009](adr/0009-betriebspruefungen.md). Messung, Benachrichtigungen, Rechte- und Sicherheitsprüfungen sind technisch umgesetzt. Die Abnahme des VPS und des getrennten Schweizer Speichers bleibt offen. Kein Nachweis einer realen Monatsquote oder einer rechtlichen Freigabe. |
| #90, #98, #145–#147 | [Pilotprotokoll](pilotprotokoll.md) mit lokaler Dreirollenprobe, Korrektur und zwei Revisionen. Die Zuständigkeit für das führende System ist entschieden. Benannte Pilotverantwortliche, reale FZAG-Validierung und die fachliche Umstellungsfreigabe bleiben offen. |

## Standards

Die unabhängige Prüfung bezog sich auf `2022547`. Die Befunde stehen in der Reihenfolge des Reviews. Die Verweise nennen den jeweiligen Nachtest.

1. **Hoch · Wiederherstellung.** Die vom Bootstrap angelegten Rollen konnten mit den Rechten des Eigentümers nicht zuverlässig übernommen werden. Nachgestellt mit getrennten Logins. `0679a95` lässt den Eigentümer die Rollen erzeugen. Die [Betriebsprobe](betrieb.md) prüft danach Anmeldung, Berechtigungen und Zeitgrenzen.
2. **Hoch · B5-Import.** Die globale Bedingung `skipped.length === 0` verwarf beim Überspringen eines Geräts auch die Herkunft aller anderen Blätter. `d3efd24` ordnet Auslassungen dem betroffenen GA-Gerät zu. Die [Integrationstests](../apps/api/tests/imports/b5-import.test.ts) prüfen auch die Wiederholung.
3. **Hoch · Alarmversand.** Nach einem SMTP-Ausfall konnte die Erholung vor der nächsten Probe den noch ausstehenden Alarm verdrängen. `0679a95` sichert die Übergänge vor dem Versand. Mailpit empfing nach dem Unterbruch Alarm und Entwarnung in dieser Reihenfolge.
4. **Mittel · Verfügbarkeit.** Schon wenige Messstunden konnten das Monatsziel erfüllen. `0679a95` prüft einen abgeschlossenen Schweizer Kalendermonat, alle Geschäftsminuten und die ungerundete Quote in den [Monatstests](../apps/api/tests/monitor.test.ts).
5. **Mittel · Datenbankprüfung.** Ein Mandant und ein vorhandenes Schema allein belegten keine verwendbare Wiederherstellung. `0679a95` prüft den archivierten Migrationsstand, Tabellen, Spalten, Rollen und RLS. Die Betriebsprobe entfernt absichtlich eine Referenztabelle und erwartet eine Ablehnung.
6. **Mittel · Mandantengrenze.** Beim Lesen der B5-Herkunft fehlte die ausdrückliche Mandantenbedingung neben RLS. Kein Datenabfluss nachgewiesen. `d3efd24` prüft im Test auch ungleiche Transaktion und Abfrage.
7. **Niedrig · Entwicklungsanmeldung.** Ein direkter Request im Router umging den generierten Client. `590f801` stellt die Entwicklungsroute für die Generierung bereit. Die Produktionsprobe verlangt, dass sie dort nicht erreichbar ist.
8. **Hinweis · PR-14.** Die Prüfung von NC-Adresse und Klasse war mehrfach implementiert. `607510c` verwendet eine gemeinsame Regel für Fachprüfung, Sammeländerung, Einfügen und Inline-Eingabe. Ein Konflikt mit NC007 verhindert den Versand.

## Spec

1. **FA-706** fordert «Sperre pro Feldgerät inklusive seiner BACnet-Objekte». Beim Öffnen der Spezifikation aus einer geschlossenen Zeile fehlte die Sicherung. `617307d` bezieht Spezifikation und eigene Objekte ein. Geprüft mit [zwei Browserprofilen](mehrbenutzerpruefung.md).
2. **T-03** verlangt «Spalten B–BG inhaltlich gleich wie Original». Die Erkennung namenloser Zeilen übersah beispielsweise eine alleinige Angabe in AT. `d3efd24` prüft den gesamten Bereich einschliesslich 0 und Falsch. Die Originaldatei enthält elf namenlose Zeilen mit Stempeln.
3. **ADR 0008** hält fest «Massgebend ist jedes GA-Gerät einschliesslich der eigenen MS/TP-Blätter.» Das pauschale Verwerfen der Herkunft bei einer Auslassung verletzte diese Trennung. `d3efd24` korrigiert sie pro Blatt.
4. **Kapitel 6.6** verlangt «Einheiten als BACnet Engineering Units» und «Hi/Low-Limit aus Alarm/Definition». Unbekannte explizite Einheiten und Grenzwerte nach Zeilenumbrüchen wurden nicht verlässlich behandelt. `d0f875d` prüft beides einschliesslich Mehrfachangaben. Die [GMS-Prüfung](gms-abnahme.md) bleibt eine Prüfausgabe.
5. **Kapitel 7.5** verlangt «Überwachung von Fehlern und Antwortzeiten». Der Ausfall konnte bei gleichzeitig gestörtem Mailversand ungemeldet bleiben. `0679a95` bewahrt ausstehende Übergänge und wiederholt den Versand.
6. **Kapitel 7.5** verlangt «mindestens 99.5 % pro Monat». Die frühzeitige positive Monatsbewertung konnte einen lückenhaften Betrieb verdecken. `0679a95` weist fehlende Minuten aus und verneint das Erreichen des Ziels bei unvollständiger Messung.

Das Review meldete keine unbeauftragte Erweiterung. Alle aufgeführten Implementierungsbefunde wurden nachgeprüft.

**Reviewbilanz** · Standards 8 Befunde, schwerster Befund beim Wiederanlauf mit getrennten Rollen. Spec 6 Befunde, schwerster Befund bei der fehlenden Gerätesperre im Dialog.
