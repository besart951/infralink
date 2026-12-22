# BACnet und die Standortangaben der FZAG

**R01 bezeichnet einen Anlageteil.** Die Kombination aus Anlage und Kürzel identifiziert den Raum im Projekt. Erst die bestätigte Raum-Nr. am Feldgerät gibt Auskunft über dessen Raum. Aus «UG01» allein lässt sich keine solche Zuordnung ableiten.

## Beispiel aus der Liste 228 1111 00

| Ebene | Wert | Was InfraLink daraus ableitet |
| --- | --- | --- |
| Gebäudegruppe / IWS | 228 / B15 | Namenssegment `B015_228` |
| Schrank | 228 1111 00 · 1-125 | Standort des Schranks aus R_Nr_S |
| Anlage im Schrank | 228 1721 · 0-221B | Eigener Standort aus R_Nr_AN |
| SPS BAA | C6 Klimazentrale Busgate Süd · C7 B15 1-125 | Beschreibung und Einbauort des Controllers |
| Anlage 1811 · R01 | 0-120 | Eigenes Raumkürzel dieser Anlage |
| Anlage 2111 · R01 | 1-112 | Dasselbe Kürzel hat hier einen anderen Bezug |
| Anlage 2111 · R03Vtl14 | R «Decke 1-146» · BB «G1 Ruheraum 1-146» | 1-146 vorschlagen, je Gerät bestätigen |
| Anlage 2111 · R03Vtl15 | R «Heizkoerper 1-146» · BB «G1 Küche 1-144» | Beide Angaben anzeigen, keine stille Korrektur |
| Anlage 2111 · Z03 | G0 Zone 3 | Ohne eindeutigen Vorschlag bleibt die Raumnummer offen |

Der Device Name **B015_228_1111_BAA** enthält die erste Anlage des Schranks. Im Object Name **B015_228_2111_BAA_R03Vtl14_AO01** steht die Anlage des Feldgeräts. Ein Wechsel der Raumnummer lässt beide Namen sowie R und BB unverändert.

## Prüfumfang

| Thema | Grundlage | Umsetzung und Nachweis |
| --- | --- | --- |
| Standort | [KBOB A.1][ort], FZAG Nummerierungskatalog Elektro 2023 V2.0, Kap. 1.2, 2.4, 3.1 | Schrank, Anlage, C7 und Montageort separat. Keine Umrechnung von Geschossen. [#240](https://github.com/besart951/infralink/issues/240) |
| Räume / Zonen | B4 und B5, FA-210, PR-16 | R01–R99 und Z01–Z99 je Anlage. Nur bestätigte Werte erfüllen die Raumpflicht. Vorschau und Korrektur je Auswahl. [#241](https://github.com/besart951/infralink/issues/241), [#242](https://github.com/besart951/infralink/issues/242) |
| SPS / MS/TP | [KBOB 5.3.1–5.3.3][namen], B5 C2–C10 | C4 gegen C2, C3 und Kopfblöcke prüfen. Vorlagenhinweise überschreiben keine Daten. C7 des Busses bleibt als Herkunft erhalten. Tabelle 6 nennt Mindestkapazitäten. [#243](https://github.com/besart951/infralink/issues/243) |
| Namen | [KBOB 5.3.3][namen], FZAG 1.2 | Netzwerkweite Eindeutigkeit ist das Ziel. InfraLink prüft Device Names und Object Names im Mandanten über Projektgrenzen. Auch bei 6500.01 und 6500.02, deren Zusatz im Namen fehlt. [#244](https://github.com/besart951/infralink/issues/244) |
| Objekte und Katalog | [KBOB 5.3.4–5.3.6][namen] und 6.2, FZAG B2–B5 | Einheiten, Zustandstexte und Meldeklassen getrennt prüfen. Die FZAG verwendet z. B. NC007 sowie HW-Anzahlen in AP–AS. |
| Import und Referenz | T-01 bis T-03, [ADR 0008][adr] | 21 Anlagen, 355 Feldgeräte und 1’890 Objekte. 34 unbekannte B4-Quellzeilen für 33 Geräte, eine weitere Zeile ohne Anlagecode. Der Bericht reicht bis Gerät 355. [#245](https://github.com/besart951/infralink/issues/245) |

**Betriebsgrenzen.** Die [EDE-Prüfausgabe][ede] umfasst vier CSV-Dateien pro Controller. Die Abnahme am Ziel-GMS bleibt offen (OP-02). Für die Inbetriebnahme sind insbesondere Fremdgeräte und weitere Namenskonflikte im realen Netz, die tatsächlich unterstützten BACnet-Properties, Meldewege und die Netzkonfiguration vor Ort zu prüfen. Die Listenprüfung allein belegt keine Geräte- oder Anlagenzertifizierung.

## Bestehende Projekte

- Vor Migrationen sichern. 0026 markiert nur nachweislich automatisch übernommene, unveränderte B5-Raumtexte. Sie bleiben in der Vorschau sichtbar. Eine Versionsänderung schützt vor älteren Entwürfen. Das Änderungsprotokoll hält auch die Bestätigung bei identischem Text fest.
- 0027 prüft den Bestand und bricht bei Namenskonflikten ab. Namen müssen dann fachlich geklärt werden. Es erfolgt keine automatische Umbenennung.
- Historische Abweichungen bleiben im gekennzeichneten Referenzexport auf unveränderte Daten beschränkt. Bereits vor der Erweiterung verworfene Kopfwerte lassen sich ohne Originaldatei nicht rekonstruieren. Für Stammdaten bleibt die Anlagedatenbank führend.

[ort]: https://www.kbob.admin.ch/dam/de/sd-web/znxVmQA1JG7b/20211130_KBOB-Empfehlung_BACnet_2021_V2.0_Publikation_DE.pdf#page=65
[namen]: https://www.kbob.admin.ch/dam/de/sd-web/znxVmQA1JG7b/20211130_KBOB-Empfehlung_BACnet_2021_V2.0_Publikation_DE.pdf#page=24
[ede]: https://www.kbob.admin.ch/dam/de/sd-web/znxVmQA1JG7b/20211130_KBOB-Empfehlung_BACnet_2021_V2.0_Publikation_DE.pdf#page=19
[adr]: ./adr/0008-b5-referenzausgabe.md
