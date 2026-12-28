# Pilotprotokoll zur Excel-Ablösung

**Stand 28.12.2026 · Lokale Probe durchgeführt. Kein Produktivwechsel.** Referenz für den Ablauf sind
[Pflichtenheft, Kapitel 2, 6 und 8](pflichtenheft.md) und [#98](https://github.com/besart951/infralink/issues/98).
Die Testdaten unten dienen der technischen Kontrolle. Das Pilotteam trägt seine eigenen
Ergebnisse in einer geschützten Kopie ein. In GitHub gehören ausschliesslich anonymisierte
Befunde, Laufkennungen und Verweise auf freigegebene Nachweise.

## Lokale Pilotprobe mit Excel-Kontrolle am 28.12.2026

**T-38 · Technischer Durchlauf mit Testrollen. Die FZAG-Abnahme bleibt offen.** Der [Prüfnachweis zu #98](pruefungen/98.md) trennt die folgenden Stände. Bei einer Wiederholung zuerst die Kontrollkopie sichern und prüfen. Die Änderungen für Planung und Ausführung gehören ausschliesslich in eine eigene Arbeitskopie.

| Stand | Kontrolle | Ergebnis der Testrollen |
| --- | --- | --- |
| Unveränderte Excel-Kontrollkopie | T-01 bis T-03 · Raum 1-125, 21 Anlagen, IWS B15 | AAA 116 Geräte und 663 Objekte, BAA 165 und 820, CAA 74 und 407. Die Wiederholung fügte keine Geräte, Objekte oder Anlagen hinzu. Referenzausgabe und Arbeitsstand separat geöffnet. |
| BAA in der Arbeitskopie | T-04 und T-06 · Ventil in 2111, R03 | Position 32 vorgeschlagen, Gerät mit zwei Objekten angelegt. PR-01 nannte bei der Dublette das vorhandene Gerät und schlug Position 33 vor. |
| AAA in der Arbeitskopie | T-05 und T-09 · B4-Antrag in 4211 und Pumpenvorlage | Nach der Testfreigabe ist die Kombination wählbar. Die Änderung der Vorlage lässt die erfasste Pumpe mit neun Objekten unverändert. |
| AAA in der Arbeitskopie | T-07 und T-08 · Planung, Ausführung und Abnahme | Rückweisung, Korrektur und erneute Einreichung. 277 Objektabweichungen und 37 Varianten bestätigt. Ein offener Platzhalter sperrte die Einreichung zur Abnahme. Zwei benannte Revisionen mit je 117 Geräten und 672 Objekten. Nach der Testabnahme ist die Bearbeitung gesperrt. |
| Separates Testprojekt | T-16 · abgeleitete Variante | Variante 2 von AaaVerNN ohne AV01 für zwei Geräte. Die Bestätigung betrifft genau eine Variante. Die bestehenden Varianten der Kontrollkopie bleiben unverändert. |

Der [lokale GMS-Vergleich](pruefungen/143.md) verwendet die freigegebene Prüflieferung von AAA mit 663 Objekten. Die beiden Revisionen der Arbeitskopie mit 672 Objekten dienten der [Wiederanlaufprobe](pruefungen/93.md). Für die Überwachung wurden Alarm und Entwarnung einschliesslich einer SMTP-Störung erprobt. Diese Nachweise lassen die reale Betriebsabnahme, OP-02 und T-12 offen.

**Gesamtbewertung zurückgestellt.** Im Testlauf sind fünf von zwölf Voraussetzungen erfüllt. Für die übrigen sieben werden externe Belege gebraucht. Die drei Teilentscheide zu B5, der Anlagedatenbank und der XLSX-Übergabe bleiben offen. Es gibt keine Produktivumstellung.

## Lokale Durchführung am 20.12.2026

**Ergebnis für #145, #146 und #147.** Der technische Ablauf gelang in einer isolierten PostgreSQL-18-Instanz mit Chrome, drei getrennten Sitzungen und WebSockets. Die Testkonten spielten Planung, Ausführung und Bauherrschaft. Es gab keinen Kundenzugriff, keine produktive Umstellung und keine fachliche Abnahme durch die FZAG oder den GMS-Integrator.

Softwarestand `a4f5927` mit den im Pilot nachgeprüften Korrekturen in `eb82169`. Grundlage waren der Katalog V2.2.3 und der Referenzschrank. Für die Statusübergänge wurde zusätzlich ein leerer Testcontroller DAA mit zwei Anlagen angelegt. Die vollständige B5-Kontrolle fand **vor** dieser Ergänzung statt. Die Testdatenbank war ausschliesslich für die Probe bestimmt. Als Rückfallweg dienten eine frische Instanz und der Neuimport der unveränderten Dateien.

| Ortszeit Schweiz | Aufgabe und beobachtetes Ergebnis |
| --- | --- |
| 22.53–22.56 | Planung legte ein Ventil mit optionaler Freigabe und ein zweites Gerät aus AaaVerNN ohne AV01 an. Der Import belegte bereits die Varianten 2 bis 6. Variante 7 enthielt zehn Objekte und erschien in der Prüfung genau einmal. Der isolierte T-16 testet Variante 2 und das zweite Projekt. Die Ausführung hatte nur Lesezugriff. |
| 22.56–22.57 | Bauherrschaft wies den Controller mit Begründung zurück. Der Kommentar erschien in der Planung. Die Korrektur des individuellen Texts änderte drei Beschreibungen. Nach erneutem Einreichen bestätigte die Bauherrschaft die Variante, erledigte den Kommentar und gab «Rev. A Pilot Planung» frei. |
| 22.57–23.05 | Nach dem Start der Ausführung blieb die Planung lesend. Neun Befunde verhinderten die Einreichung. Die Ausführung ergänzte je Gerät Lieferant, Fabrikat, Typ und BMK sowie zwei Alarmgrenzen. Die Zeit umfasst Diagnose und Nachtests der unten genannten Bedienprobleme. Nach dem Sammelspeichern waren alle neun Befunde behoben. |
| 23.05–23.07 | Die Bauherrschaft sah den Verlauf und nahm «Rev. B Pilot Abnahme» lokal ab. Danach konnte die Ausführung die Daten nicht mehr bearbeiten. Der Objektvergleich ergab unter 13 Objekten eine Änderung an der Alarmdefinition, keine Zugänge oder Abgänge. Beide Geräte-BMK und Spezifikationen waren in der B5-Datei von Rev. B enthalten. |

**Unabhängige Kontrolle.** Keine manuelle Excel-Eingabe. Excel 16.0 öffnete beide Downloads schreibgeschützt und makrofrei. Die zwei Geräte und 13 Objekte waren in beiden Ständen enthalten. Rev. A enthielt die offenen Grenzwerte und noch keine BMK oder Spezifikationen. Rev. B enthielt High_Limit 31 und Low_Limit 5. Ein zweiter Export von Rev. A war bytegleich mit dem ersten. Der Zeitbedarf von rund 14 Minuten inklusive Fehleranalyse ist keine Schätzung für die Arbeit der Fachrollen.

### Im Ablauf korrigierte Befunde

- **FA-705, #146.** Beim ersten Laden stand kurz «Keine offenen Kommentare» trotz einer Rückweisung. Jetzt bleibt bis zur Antwort eine Ladeanzeige sichtbar. Mit künstlich verzögerter echter Antwort und anschliessendem Wechsel auf «Alle» nachgeprüft.
- **FA-508, PR-15, #134.** Ein Komma trennt im Platzhalterfeld keine Werte. Die Nummer der offenen Stelle war nach teilweiser Eingabe unklar. Die Felder zeigen nun den Strichpunkt und die resultierende Vorlage vor dem Speichern, auch bei schmalem Bildschirm. Ein leerer Grenzwert bleibt offen.
- **FA-554, FA-708, #141.** Direkt nach dem Speichern der Spezifikation liess sich beim Aufklappen vorübergehend ein veraltetes Detail bearbeiten. Der Server lehnte Version 4 bei aktuellem Stand 5 korrekt ab. Der Entwurf blieb erhalten. Der Nachtest mit angehaltener Detailantwort zeigte die Ladeanzeige, nach Freigabe der Antwort wurde Version 6 mit HTTP 200 gespeichert. Auch das gemeinsame Speichern beider Geräte gelang. Bestehende Entwürfe behalten ihren Konfliktschutz.

Den fachlichen Pilot weiterhin getrennt protokollieren. Unverzichtbar sind benannte Verantwortliche, die bestätigte GMS-Übernahme, die Nachweise für die reale Betriebsumgebung und der Entscheid der Fachrollen zur Umstellung.

## 1 · Auftrag und Stammdaten (#145)

Für importierte Stammdaten bleibt die Anlagedatenbank führend. Änderungen an Nummern, Schrankzuordnungen, Bezeichnungen und Schrank- oder Anlagenräumen sind dort abzustimmen. In InfraLink erfasste Vorschläge bleiben bis zur Bestätigung provisorisch. Die Zuordnung von Raum oder Zone zum Feldgerät und eigene Bemerkungen werden unabhängig davon in InfraLink gepflegt. Die Tabelle dokumentiert noch ausstehende personelle Zuständigkeiten für einen realen Pilotbetrieb.

| Vor dem Start festhalten | Eintrag |
| --- | --- |
| Pilotkennung, Umgebung, Zeitraum, Softwarestand, Katalogversion | offen |
| Mandant, Projekt, Schrank, Controller, einbezogene Varianten und Ausschlüsse | offen |
| Pilotleitung und Person mit Abbruchentscheid, Stellvertretung | offen |
| MTE für Import, Prüfung, Freigabe und Abnahme | offen |
| IH-Koordination für Nummern, Kontakt für die Anlagedatenbank | offen |
| Planer Phase 3, Unternehmer Phase 5, unabhängige Excel-Kontrolle | offen |
| GMS-Integrator, Betrieb für Sicherung und Wiederherstellung | offen |
| Vergleichsstand B5 und «Anlagen aktiv» je mit Datum, Version, Prüfsumme, geschütztem Ablageort | offen |
| Letzter freigegebener Arbeitsstand und getesteter Wiederherstellungspunkt | offen |

Mit der IH-Koordination und MTE vor dem ersten Import die folgende Tabelle ausfüllen.
Die offizielle Nummernvergabe bleibt laut Kapitel 1.2 bei der IH-Koordination (VM.7/SAP).
Für jede Zeile den Meldeweg bei Abweichungen und die Person festlegen, die eine Korrektur bestätigt.

| Gegenstand | Verhalten gemäss Pflichtenheft | Führendes System, Pflege, Freigabe, Meldeweg |
| --- | --- | --- |
| Schrank- und Anlagenummer | InfraLink schlägt provisorisch vor. Importierte Nummern gelten als bestätigt. | VM.7/SAP für Vergabe, Abgleich offen |
| Schrankraum und Anlagenraum | R_Nr_S und R_Nr_AN werden getrennt übernommen. | offen |
| Raum bzw. Zone am Feldgerät | Zuordnung separat vom Schrankraum prüfen. | offen |
| Anlagen, Namen, Schrankzuordnung, IWS | Umbenennung prüfen, fremde Zuordnung als Konflikt melden. | offen |
| Korrekturen und fehlende Einträge | Quelle und lokale Bemerkung getrennt führen. Fehlendes bleibt erhalten. | offen |

**Entscheid vor Pilotbeginn** · Gültiger Quellstand ___ · Änderungsfenster ___ · Importverantwortung ___ ·
Rückmeldung an die Quelle ___ · Freigabe durch IH und MTE mit Datum ___.

### T-01 wiederholen

1. In einer isolierten Pilotumgebung die Kontrollkopie schreibgeschützt sichern. Keine
   gleichzeitige Pflege am Vergleichsstand. Importvorschau für das Blatt «Anlagen aktiv»
   mit Bauherrenrechten öffnen. Neue, geänderte, fehlende und fehlerhafte Einträge zählen.
   Bei ungeklärten Abweichungen vor der Übernahme anhalten. Gültige Zeilen können trotz
   anderer fehlerhafter Zeilen übernommen werden.
2. Nach Übernahme die Zuordnung B15 zur Gebäudegruppe 228, Schrank 228 1111 00,
   Raum 1-125 und diese 21 Anlagen einzeln vergleichen.

   `1111 1116 1721 1722 1723 1724 1725 1726 1727 1728 1729 1731 1741 1811 2111 3611 3612 3613 3614 4211 5712`

3. Identischen Stand erneut einlesen. Keine neuen oder geänderten Anlagen erwarten.
   Dieselben IDs, Versionen, Räume und Schrankzuordnungen prüfen.
4. In der isolierten Umgebung eine zusätzliche Anlage mit provisorischer Nummer anlegen.
   In einer Testkopie der Quelldatei diese Nummer ergänzen, eine Bezeichnung ändern
   und einen anderen Eintrag auslassen. Nach dem Import Änderung und Bestätigung
   erwarten. Der fehlende Eintrag bleibt bestehen und wird gemeldet. Eigene Bemerkungen
   bleiben erhalten. Vor Schritt 5 zum Stand aus Schritt 2 zurückkehren.
5. In der Testkopie 228 2111 dem falschen Schrank 228 4611 00 zuweisen. Vorschau und
   Übernahme müssen den Konflikt mit Zeile und bisherigem Schrank melden. Die ursprüngliche
   Anlage darf weder verschoben noch überschrieben werden. Kontrollstand wiederherstellen.

| Lauf | Quelle und Stand | Neu / geändert / unverändert / fehlend / Konflikte | Ist-Abweichung, Ticket, Entscheidung |
| --- | --- | --- | --- |
| Vorschau und Erstimport | offen | offen | offen |
| Wiederholung | offen | offen | offen |
| Änderungen und Konflikt | offen | offen | offen |

**Technischer Nachweis** · [API-Tests für FA-201 und FA-202](../apps/api/tests/structure/plant-database-import.test.ts)
mit synthetischer XLSX und PostgreSQL ausführen.

```sh
vp test apps/api/tests/structure/plant-database-import.test.ts
```

Die Wiederholungsdatei enthält 21 Anlagen des Referenzschranks und eine Anlage des zweiten
Schranks. Der Test erwartet deshalb 22 unveränderte Anlagen in der Datei. Der Abgleich der
21 Referenzanlagen erfolgt separat. Reale Quellstände und fachliche Zuständigkeiten sind offen.

## 2 · Durchlauf pro Controller im echten Pilot (#146)

Vor dem Start die Ergebnisse von #145, #127, #141, #129, #130, #133, #134 und #135
mit dem installierten Stand abgleichen. Planer und Unternehmer führen die Arbeit in
InfraLink aus. Die Kontrollperson vergleicht getrennt mit Excel. Jede nötige manuelle
Excel-Korrektur als Hindernis protokollieren.

| Schritt | Verantwortliche Rolle und erwartetes Ergebnis | Ist, Revision oder Ticket |
| --- | --- | --- |
| T-04, T-06 | Planer legt in BAA, Anlage 2111, R03 ein Ventil an. Nach R07Vtl31 folgt der Vorschlag 32. Name `B015_228_2111_BAA_R03Vtl32_AO01` prüfen. Zweites Speichern mit gleichem Namen wird mit Hinweis auf das erste Gerät blockiert. | offen |
| T-05 | Planer prüft, dass Anl + Sol für 4211 gesperrt ist, und stellt einen Antrag. Nach Freigabe durch MTE neue B4-Version und Wählbarkeit prüfen. | offen |
| T-09 | MTE erweitert AaaPueNN um ein Objekt und veröffentlicht die Vorlage. Betroffene Geräte erscheinen als veraltet mit sichtbarem Unterschied und bleiben bis zur Übernahme unverändert. | offen |
| T-16 | Planer leitet AaaVerNN Variante 2 ohne AV01 ab und legt damit ein Gerät an. AV01 fehlt am Gerät. Anderes Projekt bleibt unverändert. MTE prüft und bestätigt die Variante genau einmal. | offen |
| Prüfung Phase 3 | Planer reicht ein. MTE kommentiert und weist zurück. Planer korrigiert und reicht erneut ein. MTE prüft Abweichungen, gibt eine benannte Revision frei und kontrolliert die Sperre. | offen |
| T-07, T-08 | MTE startet Ausführung. Planer hat Lesezugriff. Unternehmer ergänzt U-Objekte, BMK und Spezifikationen. Offenes `???` blockiert die Einreichung. Liste offener Platzhalter prüfen. Nach Korrektur erneut einreichen. | offen |
| Abnahme Phase 5 | MTE vergleicht Kontrollstand und Historie, prüft offene Kommentare, nimmt ab und kontrolliert die gesperrte Revision. | offen |

Je Arbeitsschritt eine Zeile ergänzen. Pflichtlücken mit reproduzierbaren Schritten, Soll,
Ist, Priorität und Verantwortlichkeit als Issue unter #98 verknüpfen.

| Lauf, Rolle, Schritt | Minuten InfraLink / Kontrolle | Excel-Eingriff und Grund | Bedienproblem oder Datenabweichung | Folgeissue, Zuständigkeit, Nachtest |
| --- | --- | --- | --- | --- |
| offen | offen | offen | offen | offen |

## 3 · Abbruch und Rückfall

Bei Datenverlust, unerklärter Umnummerierung, falschen Rechten, übergangenen Sperren,
abweichenden Pflichtwerten oder nicht wiederherstellbarem Stand den betroffenen Durchlauf stoppen.
Keine Ausgabe an nachgelagerte Systeme freigeben. Pilotleitung und MTE informieren.

1. Letzte gültige Revision und betroffene Änderungen seit dem Kontrollstand festhalten.
   Fehlerhaften Stand isolieren und Protokolle geschützt sichern.
2. Betrieb prüft die Wiederherstellung gemäss #93 in einer getrennten Umgebung.
   Kontrollkopie unverändert erhalten. MTE gleicht IDs, Summen, Namen und Revisionen ab.
3. Pilotleitung bestimmt den einzigen gültigen Arbeitsstand. Bei Rückfall den bisherigen
   freigegebenen Prozess fortführen. Zwischenzeitliche Änderungen einzeln abgleichen.
4. Ursache und Nachtest dokumentieren. Wiederaufnahme erst nach Bestätigung der zuständigen
   Rollen. Zeitpunkt ___ · Entscheid ___ · Freigegebener Stand ___ · Bestätigung ___.

## 4 · Entscheid zur Umstellung (#147)

| Voraussetzung | Nachweis mit Stand, Ergebnis und Prüfer |
| --- | --- |
| T-03, vollständige B5-Gegenprüfung (#127) | [Lokaler Rückvergleich](b5-restvergleich.md) bestanden. 23 Rohmeldungen mit vollständigem Herkunftsnachweis. |
| OP-02 und T-12, bestätigter GMS-Import ohne Nacharbeit (#142, #143) | [Vorschlag EDE 2.3](pruefungen/142.md) und [synthetischer Nachtest](pruefungen/143.md) lokal geprüft. Formatbestätigung und echter Import bleiben offen. |
| Pilotprotokoll, Abnahme und offene Pflichtlücken (#146) | Lokale Rollenprobe oben bestanden. Reale Abnahme durch das Pilotteam steht aus. |
| Formatprüfung (#139, #140) | Lokal geprüft mit Testrolle Excel-Kontrolle. Stand vom 28.12.2026, beide Ausgaben zu 228 1111 00 mit je 1’890 Objekten in Excel 16 geöffnet. Die fachliche Bestätigung bleibt offen. |
| T-11, frühere Versuche (#90, #150) | Nicht bestanden. B5-Import 70,1 s. Vor der Korrektur auch 71’947 ms für den Import und 1’249,8 ms für eine Abfrage. Die Testrolle Betrieb dokumentiert beide Versuche im [Leistungsnachweis](pruefungen/90.md). |
| T-11, Nachtests (#90) | Testrolle Betrieb, Stand [140112a](https://github.com/besart951/infralink/commit/140112a5870a80c260e951e70ef7254ca50e7ab8). Lokal geprüft mit 150 SPS und 100’461 Objekten. Import 3’258 ms, bei Wiederholung 4’648 ms. Die vollständigen Messungen und früheren Fehlschläge bleiben im [Leistungsnachweis](pruefungen/90.md) sichtbar. |
| Bereitstellung (#92), Wiederherstellung (#93), Überwachung (#94), Sicherheitsprüfung (#96) | [Migrationsschutz](pruefungen/92.md), [Wiederanlauf](pruefungen/93.md), Alarmierung und lokale Rechteprüfungen erprobt. Nachweise am Betriebsort und externe Bestätigungen offen. |

| Bereich | Entscheidung und Umfang | Verbleibende Excel-Nutzung | Offene Arbeit, Priorität, Person, Termin |
| --- | --- | --- | --- |
| B5-Objektliste | Keine Produktivumstellung | Unabhängiger Kontrollstand bis zur Freigabe | Vorrang haben die Fachabnahme und der GMS-Import. |
| Anlagedatenbank | Quelle bleibt führend | Import «Anlagen aktiv» | Verantwortliche für reale Übergabe noch eintragen |
| Makros und XLSM (#144) | XLSX genügt, Bearbeitung und Stempel in InfraLink | Lesende Kontrolle | Kein Makropaket vorgesehen |

Entscheide vom 20.12.2026 gemäss [Makroprüfung](makro-abnahme.md) und [Entwurfsprüfung](review-182/README.md). Vor Abmeldung oder Arbeitsplatzwechsel «Alle speichern» und den Erfolg prüfen. Entwürfe bleiben nur im aktuellen Tab.

Bei negativem Ergebnis oder ausstehendem Pflichtnachweis bleibt die Umstellung aus.
Fachentscheid mit Datum ___ · Betriebsfreigabe ___ · Gültiger Stand ___ · Rückfallverantwortung ___.

## Auftrag in InfraLink (FA-826, T-35)

1. Unter «Projekte» beim Kontrollprojekt «Pilotprotokoll» öffnen. Für lokale Übungen den Modus «Lokale Probe» belassen. Alle zu prüfenden SPS des Schranks, den vereinbarten Zeitraum, den Softwarestand, die Katalogversion und Ausnahmen kontrollieren.
2. B5 und «Anlagen aktiv» je mit Stand, Datum, SHA-256 und geschütztem Verweis belegen. Die unabhängige Kontrollkopie und den Wiederherstellungspunkt getrennt angeben. Verantwortliche für Prüfung, Abbruch und Rückfall ausdrücklich benennen. Testrollen ausschliesslich für die Probe verwenden.
3. Bei einer widersprüchlichen Zuordnung den betroffenen Datensatz und beide Stände im Konflikt erfassen. Die IH-Koordination über den vereinbarten Meldeweg einbeziehen. Die Ursache an der Quelle klären. Das Protokoll verschiebt keine Anlage.
4. Entscheidung und Beleg ergänzen. Erst nach der Klärung aller offenen Konflikte den gültigen Arbeitsstand, den Nachtest und die erteilte Bestätigung zur Wiederaufnahme festhalten. Die früheren Einträge bleiben im Verlauf.
5. Für einen echten Pilot einen eigenen Auftrag mit den bestätigten Zuständigkeiten anlegen. Eine Testrolle oder eine lokale Probe gilt nie als externer Beleg. Eine Betriebsumstellung ist kein Schritt dieses Ablaufs.

## Bewertung im Pilotprotokoll (FA-827, T-36)

Die Projektverwaltung erfasst die Prüfung mit einer geschützten Belegkennung und ordnet jeden Nachtest dem vorherigen Ergebnis zu. Bei 70’100 ms für den Import «nicht bestanden» wählen und den Nachtest terminieren. Auch ein späterer Messwert unter 60’000 ms lässt den Fehlversuch im Verlauf stehen.

- Die technischen Prüfungen umfassen T-01, T-02, T-03, Format und T-11. Dafür genügen lokal nachvollziehbare Belege für den jeweiligen Stand.
- Für OP-02, T-12, die fachliche Abnahme durch das Pilotteam, Bereitstellung, Wiederherstellung, Überwachung und Sicherheitsprüfung braucht es die Bestätigung der zuständigen Stellen. Ein lokaler Nachweis bleibt als solcher sichtbar.
- Gesamtbewertung mit gültigem Stand, zuständiger Rolle und Rückfallweg dokumentieren. Bei B5 die Kontrollnutzung, bei den Stammdaten die führende Anlagedatenbank und bei den Makros den Weg über XLSX getrennt beurteilen. Je Bereich den Entscheid «offen», «zugestimmt» oder «abgelehnt» mit Umfang dokumentieren. Offene Aufgaben je Bereich mit Priorität und Verantwortung benennen.

Die Bewertung schaltet keinen Dienst um.
