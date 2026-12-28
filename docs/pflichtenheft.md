# Pflichtenheft InfraLink – GA-Objektliste

Stand: 2026-12-09 · Besart Morina · Quelle: [Claude Doc](https://claude.ai/artifact/T96jvPNeoKQaPMPgJKypz1)

InfraLink ersetzt die Excel-Datei «Beilage B5 GA-Masterobjektliste FZAG» (V2.2.3) vollständig durch eine mehrmandantenfähige Webanwendung. Heute entsteht pro Schaltschrank eine eigene .xlsm-Datei. Künftig liegen alle Schaltschränke, SPS-Controller, Feldgeräte und BACnet-Objekte in einer Datenbank, werden aus versionierten Vorlagen erzeugt und als B5-Excel, CSV/JSON und EDE exportiert.

**Erster Mandant:** Flughafen Zürich AG (FZAG), Abteilung MTE. **Referenzprojekt:** Schaltschrank 228 1111 00 «Klimazentrale Busgate Süd» (IWS B15) mit 3 SPS, 1'890 BACnet-Objekten und 446 Feldgeräten.

**Das MVP umfasst:**

- Struktur Gebäudegruppe → Schaltschrank → SPS-Controller → Anlage → Feldgerät → BACnet-Objekt
- Feldgeräte aus Vorlagen der «Definition AT Funktionen», nur mit Kombinationen aus B4
- Rollen für Bauherr, Planer und Unternehmer mit Freigabe-Workflow pro SPS-Controller
- Import bestehender B5-Dateien und der Anlagedatenbank
- Export im B5-Format
- Versionierte Verwaltung von Vorlagen, B2, B3 und B4

**Wichtigste Entscheide:**

| Thema | Entscheid |
| --- | --- |
| Mandanten | Mehrmandantenfähig. Vorlagen, B2/B3/B4 und Namensschema pro Mandant |
| Stammdaten | Anlagedatenbank wird importiert. Neue Schaltschrank- und Anlagenummern werden vorgeschlagen und bleiben provisorisch, bis die IH-Koordination sie bestätigt |
| Projekte | Die Struktur ist global. Ein Projekt bearbeitet ausgewählte Schaltschränke und übernimmt bei Abnahme eine neue Revision |
| Vorlagen | Versioniert. Feldgeräte merken sich ihre Vorlagenversion, Updates werden vorgeschlagen |
| B4 | Nur definierte Kombinationen sind wählbar. Fehlende werden per Antrag beim MTE nachgetragen |
| Freigabe | Status pro SPS-Controller. Freigegebene Stände sind gesperrt |
| Grösse | Über 100'000 BACnet-Objekte pro Projekt |
| Lizenz | Die FZAG schliesst als Mandant einen Abo-/Lizenzvertrag ab. Eingeladene Planer und Unternehmer arbeiten in den FZAG-Projekten mit InfraLink, ohne eigenen Vertrag |
| Hosting | Infomaniak VPS in der Schweiz. Anmeldung per Microsoft Entra ID oder E-Mail/Magic Link |
| Zusammenarbeit | Änderungen erscheinen bei allen sofort (Live-Updates). Wer in ein Feldgerät klickt, sperrt es samt BACnet-Objekten automatisch |
| Technik | Frontend React + TypeScript mit Vite+ (vp). Backend TypeScript (NestJS), PostgreSQL, Better Auth, WebSocket. Festgelegt in ADR 0001 |

## 1 Einleitung

### 1.1 Zweck

Dieses Pflichtenheft legt fest, was InfraLink leisten muss, damit die FZAG die GA-Masterobjektliste in Excel für neue und laufende Projekte nicht mehr braucht. Es dient als Grundlage für Umsetzung, Test und Abnahme durch die FZAG.

### 1.2 Anwendungsbereich

InfraLink deckt die Erstellung und Pflege von GA-Objektlisten (FZAG-Dokumentart 42) über die SIA-Phasen 3 (Planung) und 5 (Ausführung) ab. Eingeschlossen sind Strukturverwaltung, Vorlagenverwaltung, Feldgeräte und BACnet-Objekte, Prüfregeln, Freigaben, Import und Export.

Als zusätzliche Planungsquelle dient ein vorhandenes Prinzipschema im PDF-Format (Kapitel 4.8). Die Bearbeitung ergänzt Markierungen und Zuordnungen.

Nicht im Umfang sind:

- Programmierung oder automatische Inbetriebnahme von SPS-Controllern. Manuelle Prüfprotokolle und die Mängelverwaltung sind in Kapitel 4.10 geregelt.
- Direkte Kommunikation mit BACnet-Netzen
- Erstellung von Elektroschemas
- Die Vergabe offizieller Anlagenummern. Diese bleibt bei der IH-Koordination (VM.7/SAP); InfraLink schlägt Nummern nur vor

### 1.3 Zielgruppe

- Projektleitung und Fachdienst MTE der FZAG
- Entwicklungsteam CodeLinks
- Testerinnen und Tester
- Planer- und Unternehmerfirmen als Endanwender

### 1.4 Ausgangslage

Pro Schaltschrank führen Planer und Unternehmer heute eine .xlsm-Datei mit Makros. Sie enthält:

- ein Worksheet pro SPS-Controller («Projekt Controller AAA/BAA/CAA»)
- die Vorlagen «Definition AT Funktionen»
- die Beilagen B2 (Zustandstexte), B3 (Meldeklassen) und B4 (Bezeichnungen)
- die ausgeblendete Tabelle «Abgleich\_Hierarchie B4»

Das Referenzprojekt zeigt Fehler, die eine Tabelle nicht verhindert:

- Ein Feldgerät ohne Anlagecode (`B015_228__AAA_R01Tem01`)
- «Optional»-Kopfzeilen mit falschem Anlagecode (128-mal)
- 34 von 357 Gerätezeilen mit unbekannter B4-Kombination. Die Zeilen betreffen 33 der 355 eindeutigen Feldgeräte.
- Uneinheitliche IP-Formate (`010.014.147.110` neben `10.14.147.112`)
- `#N/A` in den Objektnamen der Mastervorlage

### 1.5 Quellen

Dieses Pflichtenheft stützt sich auf:

- Beilage B5 GA-Masterobjektliste FZAG V2.2.3 (Mastervorlage)
- Beispiel einer fertigen Objektliste: 228 1111 00, Stand April 2025
- Nummerierungskatalog Elektro 2023 v2.0, MTE, genehmigt 22.06.2023
- Übersichtsplan Sektoren und Bereiche Gebäudetechnik, E 000 0009 25
- KBOB-Empfehlung BACnet Anwendung, Ausgabe Juli 2021, V2.0 (die FZAG richtet sich nach KBOB)
- Anlagedatenbank «SK und Anlagen» (Blatt «Anlagen aktiv»)
- Elektroschema AUSFÜHRUNG 228 1111 00 (swisspro, 16.03.2023)
- Anforderungsaufnahme, Sprintprotokolle 01/02 und Sitzungstranskript vom 26.02.2025
- Requirements-Engineering-Runden mit dem Projektverantwortlichen, Dezember 2026

## 2 Allgemeine Beschreibung

### 2.1 Produktperspektive

InfraLink steht zwischen der zentralen Anlagedatenbank der FZAG (Schaltschränke und Anlagen aus VM.7/SAP) und den Abnehmern der GA-Objektliste: GMS/GLS-Integrator, SPS-Programmierer und Instandhaltung. InfraLink übernimmt Stammdaten per Import, ergänzt Controller, Feldgeräte und BACnet-Objekte und liefert die Objektliste als B5-Excel, CSV/JSON und EDE aus.

### 2.2 Hierarchie

Jedes BACnet-Objekt hängt an genau einem Feldgerät, jedes Feldgerät an genau einer Anlage eines SPS-Controllers. Ein Controller steuert mehrere Anlagen, im Referenzprojekt 9 Anlagearten auf Controller AAA und 13 auf BAA. Die Gebäudegruppe ist das Stammobjekt; IWS-Codes sind ihr n:m zugeordnet.

```mermaid
flowchart TD
  IWS[IWS-Code<br/>B15] ---|n:m| GG[Gebäudegruppe<br/>228]
  GG -->|1:n| SK[Schaltschrank<br/>228 1111 00]
  PRJ[Projekt<br/>Phasen, Team, Zeitraum] -->|bearbeitet| SK
  SK -->|1:n| AN[Anlage<br/>228 2111]
  SK -->|1:n| SPS[SPS-Controller<br/>BAA]
  SPS ---|steuert n| AN
  AN --> RZ[Raum/Zone<br/>R03 = 1-146]
  AN --> FD[Feldgerät<br/>R03Vtl14]
  SPS --> FD
  SPS --> MSTP[MS/TP-Gerät]
  VL[Vorlage<br/>versioniert] -->|erzeugt| FD
  FD -->|1:n| BO[BACnet-Objekt<br/>…_R03Vtl14_AO01]
```

Das Feldgerät ist der Knoten, an dem Controller, Anlage, Raum/Zone und Vorlage zusammenkommen; seine BACnet-Objekte erben daraus ihren Namen.

### 2.3 Benutzerklassen und Rollen

Benutzer gehören zu einer Firma. Jede Firma hat einen Typ: Bauherr, Planer oder Unternehmer. Pro Firmentyp gibt es eine Admin-Rolle und eine Mitarbeitenden-Rolle; die Admin-Rolle erbt alle Rechte der Mitarbeitenden ihrer Firma. Rechte gelten pro Projekt und hängen von der Phase ab.

Ein Benutzerkonto (eine E-Mail-Adresse) kann bei mehreren Mandanten mitarbeiten; nach der Anmeldung wählt die Person den Mandanten. Firma und Rollen gelten pro Mandant. Mandanten-Admin und Bauherr/MTE gelten für alle Projekte ihres Mandanten; Planer, Unternehmer und Lesezugriff werden pro Projekt zugewiesen. Anmelden kann sich nur, wer eingeladen wurde, auch per Entra ID; Entra ID nur für Adressen der Domains des Bauherrn (Standard zrh.ch). Nur der Mandanten-Admin vergibt oder entzieht Admin-Rollen; Planer- und Unternehmer-Admins verwalten nur Mitarbeitende ohne Admin-Rolle ihrer Firma (geklärt am 8.12.2026).

| Rolle | Firma | Darf |
| --- | --- | --- |
| Mandanten-Admin | Bauherr | Mandanteneinstellungen, Firmen, Benutzer, Namensschema; alle Rechte des Bauherrn |
| Bauherr / MTE | Bauherr | Vorlagen, B2, B3, B4 pflegen und versionieren; B4-Anträge entscheiden; SPS prüfen, freigeben, abnehmen; Revision öffnen; alle Projekte lesen und bearbeiten |
| Planer-Admin | Planer | Mitarbeitende der eigenen Firma verwalten und Projekten zuweisen; alle Rechte des Planers |
| Planer | Planer | In Phase 3: Struktur, Feldgeräte, P- und U-Objekte bearbeiten, SPS zur Prüfung einreichen, B4-Anträge stellen |
| Unternehmer-Admin | Unternehmer | Mitarbeitende der eigenen Firma verwalten und Projekten zuweisen; alle Rechte des Unternehmers |
| Unternehmer | Unternehmer | In Phase 5: U-Objekte, Feldgeräte-Spezifikation, BMK, B-PAT-Felder, Platzhalterwerte und Bemerkungen bearbeiten; SPS zur Abnahme einreichen |
| Lesezugriff | beliebig | Zugewiesene Projekte ansehen und exportieren |

### 2.4 Phasen und Status

Der Status gilt pro SPS-Controller. Was freigegeben oder abgenommen ist, ist gesperrt; nur Bauherr/MTE kann eine Revision öffnen. Jede Freigabe und Abnahme speichert einen benannten Revisionsstand.

| Status | Wer bearbeitet | Übergang |
| --- | --- | --- |
| Entwurf | Planer | «Zur Prüfung einreichen», nur ohne blockierende Prüffehler |
| In Prüfung Phase 3 | Bauherr/MTE (kommentiert) | Freigeben oder zurückweisen |
| Freigegeben Phase 3 | niemand (gesperrt) | «Ausführung starten» oder «Revision öffnen» (zurück auf Entwurf) durch Bauherr/MTE |
| Ausführung Phase 5 | Unternehmer, Planer nur lesend | «Zur Abnahme einreichen», nur ohne offene Platzhalter und Pflichtfelder |
| In Prüfung Phase 5 | Bauherr/MTE (kommentiert) | Abnehmen oder zurückweisen |
| Abgenommen | niemand (gesperrt) | «Revision öffnen» setzt auf Entwurf oder Ausführung zurück |

### 2.5 Einschränkungen

- Die Anlagedatenbank bleibt führend. Korrekturen an IWS, Nummern und gesteuerten Anlagen erfolgen über die geprüften Zuordnungs- und Änderungswege. Für Gebäudegruppen, Schaltschränke und SPS gibt es keine allgemeine Verschiebe- oder Löschfunktion. Der Sektor gehört zur Gebäudegruppe und die Beschreibung zum Controller. Zusätzliche Gebäudebeschreibungen und freie SPS-Anzeigenamen sind nicht vorgesehen (Entscheid 21.12.2026, #227).

- Die offizielle Vergabe von Schaltschrank- und Anlagenummern liegt bei der IH-Koordination der FZAG.
- Der B5-Export muss das bestehende Format einhalten, damit nachgelagerte Abläufe unverändert weiterlaufen.
- Daten liegen in der Schweiz (Bauherr mit kritischer Infrastruktur).
- Vertragspartner ist der Mandant (zuerst die FZAG) mit einem Abo-/Lizenzvertrag. Die FZAG lädt Planer und Unternehmer ein und verpflichtet sie, die Objektliste in InfraLink zu führen; eingeladene Firmen brauchen keinen eigenen Vertrag. Das volle Berechtigungsmodell ist deshalb von Beginn an nötig.

## 3 Fachliches Datenmodell

Die BACnet-Objekte werden als eigene Datensätze gespeichert, nicht bei jedem Aufruf aus der Vorlage berechnet. Nur so lassen sich Doubletten, Abweichungen, Revisionen und Exporte bei über 100'000 Objekten effizient prüfen. Jedes Feldgerät merkt sich, aus welcher Vorlagenversion es stammt und was davon abweicht.

### 3.1 Entitäten

| Entität | Wichtige Attribute | Beziehungen |
| --- | --- | --- |
| Mandant | Name, Namensschema, Standard-Katalogversionen | hat Firmen, Stammdaten, Kataloge |
| Firma | Name, Typ (Bauherr, Planer, Unternehmer) | hat Benutzer |
| Benutzer | Name, E-Mail, Anmeldeart (Entra ID, Magic Link) | gehört zu einer Firma; Rolle pro Projekt |
| Gebäudegruppe | Nummer 001–999, Bezeichnung, Sektor | n:m IWS-Code; hat Schaltschränke |
| IWS-Code | Buchstabe A–Z + Nummer 001–999 (B15 = B015) | n:m Gebäudegruppe |
| Schaltschrank | Nummer, Bezeichnung (max. 40 Zeichen), Raum-Nr., IWS-Code, Status provisorisch/bestätigt | gehört zu einer Gebäudegruppe; hat Anlagen und SPS-Controller |
| Anlage | Anlagenummer (7-stellig), Bezeichnung (max. 40), Raum-Nr., Status provisorisch/bestätigt | gehört zu einem Schaltschrank; Anlageart-Bereich bestimmt die Kategorie |
| SPS-Controller | Buchstabe A–Z, Device Instance, Description, Location, IP, Subnetz, Gateway, VLAN (optional), Status | gehört immer zu genau einem Schaltschrank; steuert n Anlagen; hat MS/TP-Geräte |
| MS/TP-Gerät | 2. und 3. Buchstabe des GA-Geräts, Bezeichnung | unter einem Controller; eigene Objektliste |
| Raum/Zone | Kürzel Rnn/Znn (automatisch), Raum-Nr., Name | pro Anlage nummeriert; Feldgeräte verweisen darauf |
| Feldgerät | Vorlage + Version, Anlageteil, Apparat, Position NN, Raum-Nr. bzw. Raum/Zone, Text-Individuell, BMK, Zuständigkeit P/U, aktive optionale Objekte, Platzhalterwerte, Spezifikation, Bezeichnung von Anlageteil und Apparat aus einer importierten Datei | gehört zu Controller (bzw. MS/TP-Gerät) + Anlage; hat BACnet-Objekte |
| BACnet-Objekt | Typ, Adresse, Object Name, Description, Text-Fix, Zustandstext (B2), Meldeklasse (B3), Alarm/Definition, Ref.Obj., HW-Punkte (Anzahl pro DO, AO, DI, AI), GMS sichtbar, BMK, Einheit, Bemerkung, Grösse, Zuständigkeit, Herkunft, Abweichungen | gehört zu einem Feldgerät |
| Vorlage | Muster (z. B. AaaPueNN), Titel, Objekte (Basis/optional), Platzhalter, Version, Status | gehört zur Katalogversion «Definition AT Funktionen» |
| Katalog | B2, B3, B4, Anlageart-Bereiche, Vorlagen; je mit Version | pro Mandant |
| B4-Kombination | Anlageart-Bereich, Anlageteil, Apparat, Status aktiv/auslaufend | Teil von B4 |
| B4-Antrag | Kombination, Begründung, Antragsteller, Entscheid | betrifft Feldgeräte im Entwurf |
| Projekt | Name, Phase, Start, Ende, Team | bearbeitet ausgewählte Schaltschränke |
| Prinzipschema | PDF-Original, Fundstellen, Planräume, Luftmengen, Regelzonen und Bearbeitungsstand | gehört zum Projekt, unabhängig von der späteren Gerätezuordnung |
| Planposition | Quelle, Seite, Position, Gerätebezeichnung, Plan-BMK, Regelzone und manuelle Schätzung | nach Bestätigung mit einem Feldgerät verknüpft |
| Revision | Name, Zeitpunkt, Auslöser, vollständiger Stand | pro SPS-Controller |
| Audit-Eintrag | Wer, wann, Objekt, alt, neu | zu jeder Änderung |
| Projektvorlage | Muster und Variante (z. B. AaaVerNN · Variante 2), Basis (Katalogvorlage und Version, leer bei neuem Apparat), Objekte, Status der Bestätigung | gehört zu einem Projekt; wirkt nur auf Feldgeräte dieses Projekts |

Drei Regeln der MTE prägen das Modell. Ein SPS-Controller existiert nur in einem Schaltschrank, nie ausserhalb. Die Raum-Nr. gehört zum Feldgerät; BACnet-Objekte haben keine eigene Raum-Nr. Ein HW-Datenpunkt gehört zu genau einem BACnet-Objekt. Ein Objekt führt pro Typ (DO, AO, DI, AI) eine Anzahl, wie in den Excel-Spalten AP–AS: die Freigabe BO01 einer Pumpe führt DO 1 und DI 1, die Betriebswahl MI01 Auto/Aus/Ein DI 3. Die Zähler in Zeile 14 sind die Summen. Bei Regeln ist die fertige Excel-Liste führend.

#### Standortangaben in der FZAG-Liste (FA-202, FA-203, FA-207, FA-210, #240)

[Beispiele und Prüfumfang im KBOB-Abgleich](kbob-abgleich.md)

| Angabe | Bedeutung und Quelle | Beispiel |
| --- | --- | --- |
| Gebäudesektor und IWS | Räumliche Einordnung der Gebäudegruppe und Code des Schaltschranks. Der Name verwendet den aufgefüllten Code. | B15 → B015 |
| Schrankstandort | R_Nr_S der Anlagedatenbank, physischer Standort des Schaltschranks | 1-125 |
| Anlagenstandort | R_Nr_AN derselben Zeile, z. B. Standort eines Monoblocks. Auch bei der ersten Anlage eines Standard- oder Medienschranks bleibt der Standort zunächst leer. Bei manueller Anlage kann der Schrankstandort ausdrücklich übernommen werden. | 228 1721 steht in 0-221B |
| SPS-Einbauort | Device Location in C7, eigenständige B-PAT-Angabe. Die Referenz kombiniert den IWS-Code mit der Ortsangabe. | B15 1-125 |
| Raum- oder Zonenkürzel | Laufender Anlageteil pro Anlage gemäss B4. R01 und Z01 bezeichnen weder ein bestimmtes Geschoss noch eine physische Nummer. | 2111/R03 |
| Raum-Nr. am Feldgerät | Geprüfte Standortangabe für den Datenpunkt am Feldgerät. Ein abweichender Montageort ist möglich. | 1-146 |
| Text-Individuell und Montageort | Getrennte Angaben aus B5 R und BB. Beide bleiben bei einer Raumkorrektur erhalten. | Heizkoerper 1-146 und G1 Küche 1-144 |

Der FZAG-Nummerierungskatalog 1.2, 2.4 und 3.1 unterscheidet Adresse, Geschoss und Standort. Führende Nullen, Buchstaben und Sonderorte wie «1-L125», «Schacht» und «8-Dach» bleiben erhalten. «UG01» allein erlaubt keine Zuordnung zu R01 oder Z01. Es gibt keine automatische Umrechnung zwischen Geschossbezeichnungen. KBOB 5.3.1 (Tabelle 6) nennt die von den Geräten mindestens zu unterstützenden Zeichenlängen. Daraus folgt keine Kürzung der FZAG-Texte. KBOB A.1 unterscheidet die Gerätebeschreibung vom Einbauort.

### 3.2 Feldgeräte-Spezifikation

Die Spezifikation darf leer bleiben, bis sie in Phase 5 Pflicht wird. Felder wie im Excel (Spalten AW–BG): Lieferant, Fabrikat, Typ, Motor/Ventil/Zusatzinfo, Grösse, Montageort, Phasen, AC/DC, Stromstärke, Leistung, Drehzahl. Einheiten werden normiert («24 V» statt «24V», «3 × 400 V» statt «3x400 V»).

Dazu hat jedes BACnet-Objekt eine eigene «Grösse» (Spalte BA auf der Objektzeile), z. B. «KVS 50» oder «Vnom 28.8 m³/h» am Objekt eines Ventils (geklärt am 9.12.2026).

### 3.3 Nummerierung

| Nummer | Aufbau | Beispiel | Regel |
| --- | --- | --- | --- |
| Anlagenummer | Gebäudegruppe + Anlageart + Laufnummer | 228 1111 | Keine Stelle mit 0 (111 1111 bis 999 9999). Anlagearten mit 9 am Ende (19, 39, 59, 69 …) sind für Spezialfälle; Laufnummern mit Endziffer 9 sind gültig. Einzige Ausnahme: xxx 6500, die Anlage der Medienschränke («UV Mieter/Partner»), eine pro Medienschrank (Katalog 2.2.6, 3.1, 3.2) |
| Schaltschrank-Nr. | Gebäudegruppe + erste Anlage im Schrank + 00 | 228 1111 00 | Medienschränke 6500 mit zweistelligem Zusatz .01–.99 und nur der Anlage 6500; Schrank «xxx 0000 00» für Anlagen ohne Elektroschema im Archiv FZAG, einer pro Gebäudegruppe, mit normalen Anlagen; eindeutig pro Gebäudegruppe; zweite Lüftung im gleichen Gebäude = 228 1112 00 (Katalog 2.3.1, 3.1, 4; geklärt am 8.12.2026) |
| GA-Gerät | Controller A–Z + MS/TP-Gerät A–Z + Geräteart A–Z | AAA, BAA, CAA | Controller-Buchstabe fortlaufend pro Schaltschrank, auch wenn die Controller verschiedene Anlagen steuern (wie Liste B015; geklärt am 8.12.2026, Katalog 1.2 formuliert «pro Anlage»); ohne MS/TP-Geräte «A» |
| Device Instance | IWS-Nummer + Controller-Index + Gebäudegruppe | 15 00 228, 15 01 228 | Vorschlag, änderbar; eindeutig im Mandanten |
| Position NN | 01–99 | ZulPue01 | Vorschlag: nächste freie Nummer pro Apparat, Anlage und Controller; änderbar |
| Raum/Zone | R01–R99, Z01–Z99 | R03 | automatisch pro Anlage |

### 3.4 Namensschema BACnet-Objekt

Das Schema ist eine Mandanteneinstellung. Für die FZAG gilt der Nummerierungskatalog Elektro, Kapitel 1.2:

| Stellen | Inhalt | Beispiel |
| --- | --- | --- |
| 1–4 | IWS-Buchstabe + IWS-Nummer | B015 |
| 6–8 | Gebäudegruppe | 228 |
| 10–13 | Anlageart + Laufnummer der Anlage des Feldgeräts | 2111 |
| 15–17 | GA-Gerät | BAA |
| 19–26 | Anlageteil + Apparat + Position | R03Vtl14 |
| 28–31 (NC: 28–32) | Objekttyp + Adresse, zweistellig; bei NC dreistellig = Meldeklasse | AO01, NC007 |

Trennzeichen ist der Unterstrich: `B015_228_2111_BAA_R03Vtl14_AO01`. Der Device Name eines Controllers verwendet die erste Anlage des Schaltschranks: `B015_228_1111_BAA`.

PR-01 (#244) gilt nach [KBOB 5.3.3](https://www.kbob.admin.ch/dam/de/sd-web/znxVmQA1JG7b/20211130_KBOB-Empfehlung_BACnet_2021_V2.0_Publikation_DE.pdf#page=24) über die SPS-Grenze hinweg. Der in InfraLink prüfbare Bereich entspricht dem der Device Instance (Mandant). Die Prüfung gegen Fremdsysteme im realen BACnet-Netz bleibt Teil der Inbetriebnahme. Die Zusätze .01, .02 usw. von Medienschränken stehen nur in der Schranknummer. Bei gleichem IWS-Code, Gebäude und erster Anlage überspringt der Vorschlag bereits belegte Device Names. Hat sich der angezeigte Vorschlag zwischen Öffnen und Speichern geändert, ist die neue Kennung zuerst zu bestätigen (FA-205, FA-708). Eine Korrektur oder ein Import darf keine Doppelbelegung erzeugen. Bestehende Kennungen werden nie automatisch umnummeriert. Historische Quellnamen der B5-Referenzausgabe bleiben getrennt vom Arbeitsstand.

Die Description setzt sich zusammen aus Text Anlageteil + Apparat, Text-Individuell und Text-Fix, z. B. «Raum Ventil Decke 1-146 Stellwert». Text-Individuell steht in der Regel am Feldgerät und gilt für alle seine Objekte; pro Objekt darf er überschrieben werden.

## 4 Funktionale Anforderungen

Priorität: **M** = Muss (MVP), **S** = Soll (nach MVP), **K** = Kann. Jede Anforderung gilt als erfüllt, wenn ihr Akzeptanzkriterium im Test mit dem Referenzprojekt 228 1111 00 nachgewiesen ist.

### 4.1 Mandant, Firmen und Benutzer

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-101 | Mandanten anlegen, jeder mit eigenen Katalogen, Stammdaten und Namensschema | M | Daten eines Mandanten sind für Benutzer eines anderen Mandanten weder sichtbar noch abfragbar |
| FA-102 | Firmen mit Typ Bauherr, Planer oder Unternehmer verwalten | M | Firmen-Admin sieht und verwaltet nur die eigenen Mitarbeitenden |
| FA-103 | Anmeldung per Microsoft Entra ID und per E-Mail/Magic Link | M | Ein FZAG-Konto meldet sich per SSO an, ein externer Planer per Magic Link |
| FA-104 | Benutzer Projekten mit einer Rolle zuweisen | M | Rechte wirken nur im zugewiesenen Projekt und gemäss Phase (Kapitel 2.3, 2.4) |
| FA-105 | Admin-Rollen erben die Rechte der Mitarbeitenden ihrer Firma | M | Ein Planer-Admin kann alles, was ein Planer darf, plus Benutzerverwaltung |
| FA-106 | Kürzel pro Konto (z. B. Windows-Benutzername wie SPAU0027) für die Spalte AV im B5-Export; ohne Kürzel gilt der Teil der E-Mail-Adresse vor dem @ (geklärt am 9.12.2026) | S | Ändert Anna mit Kürzel «AMU» ein Objekt, steht im Export AU = Datum der Änderung, AV = AMU |

### 4.2 Stammdaten und Struktur

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-201 | Gebäudegruppen mit n:m zugeordneten IWS-Codes verwalten | M | Gebäudegruppe 228 ist IWS B15 zugeordnet; A20 umfasst 131, 132, 133 |
| FA-202 | Schaltschränke und Anlagen aus der Anlagedatenbank importieren | M | Siehe FA-601. 228 1111 00 erscheint mit 21 Anlagen und Raum-Nr. 1-125. Nach Übernahme aus der Anlagedatenbank sind Bezeichnung und Anlagenraum in InfraLink schreibgeschützt. Eine lokale Notiz bleibt getrennt von der Importbemerkung und übersteht Folgeimporte. Eigene Anlagen bleiben bis zur Übernahme bearbeitbar, auch wenn die Nummer bereits bestätigt ist (Entscheid vom 22.12.2026, #234). |
| FA-203 | Neue Schaltschrank- und Anlagenummern vorschlagen | M | Nächste freie Nummer pro Gebäudegruppe und Anlageart, z. B. 228 1112; gezählt wird innerhalb des Anlageart-Bereichs ohne Ziffer 0 (1111, 1112 … 1119, 1121). Die Nummer wird standardmässig automatisch vergeben, eigene Eingabe nur als Ausnahme; der Server vergibt sie beim Speichern, damit zwei gleichzeitige Anlagen nicht dieselbe erhalten (geklärt am 9.12.2026). Status «provisorisch» bis zur Bestätigung |
| FA-204 | Provisorische Nummern bestätigen oder ändern | M | Bestätigen setzt Status «bestätigt»; eine Änderung benennt alle abhängigen Objektnamen um und protokolliert das. Ändert sich die Nummer der ersten Anlage oder die Schaltschrank-Nr., fragt InfraLink, ob die andere Nummer den neuen Wert übernimmt (geklärt am 8.12.2026). Erhält eine Anlage im Schrank eine tiefere Nummer als die bisherige erste Anlage, fragt InfraLink ebenso, ob die Schaltschrank-Nr. sie übernimmt. Die Schaltschrank-Nr. bleibt eindeutig; ist sie vergeben, zählt der Vorschlag zur nächsten freien Nummer hoch (geklärt am 9.12.2026). Den IWS-Code eines Schaltschranks dürfen auch Planer in Phase 3 ändern |
| FA-205 | SPS-Controller im Schaltschrank anlegen, Buchstabe automatisch | M | Dritter Controller in 228 1111 00 erhält «C»; Device Name `B015_228_1111_CAA` |
| FA-206 | Device Instance vorschlagen | M | Vorschlag 1502228 für CAA; Doppelvergabe im Mandanten wird blockiert |
| FA-207 | Kopfdaten pro Controller beim Anlegen und später pflegen. In Phase 5 darf der zugewiesene Unternehmer mit Bearbeitungsrecht die B-PAT-Felder der SPS in Ausführung ändern. | M | `010.014.147.110` wird als `10.14.147.110` gespeichert. VLAN ist optional. Neue und geänderte VLAN-IDs sind ganze Dezimalzahlen von 1 bis 4094. Unveränderte ältere Werte bleiben erhalten (Entscheid 21.12.2026, #218, #226). |
| FA-208 | Einem Controller mehrere Anlagen zuordnen | M | Controller AAA steuert 1111, 1116, 1811, 3611–3614, 4211, 5712. Nur Anlagen seines eigenen Schaltschranks (geklärt 2026-12-08) |
| FA-209 | MS/TP-Geräte unter einem Controller anlegen | M | Die Vorschau zeigt vor dem Anlegen die nächste freie GA-Kennung, z. B. BBA unter BAA. Der zweite Buchstabe wird automatisch ab B vergeben. Manuell angelegte Geräte behalten die Geräteart A, importierte Kennungen ihre Geräteart. Eine inzwischen belegte Vorschau verlangt eine neue Bestätigung. Jede Kennung erhält eine eigene Objektliste (Entscheid vom 22.12.2026, #235). |
| FA-210 | Räume und Zonen pro Anlage verwalten | M | Neuer Raum «1-146 Ruheraum» erhält das nächste freie Kürzel R03. Bei einer Korrektur zeigt die Vorschau die bisherige und die neue Raumnummer pro Gerät über alle SPS- und MS/TP-Blätter dieser Anlage. Nur ausdrücklich ausgewählte Geräte ändern sich gemeinsam mit dem Raum. Fremdsperren, fehlende Rechte oder veraltete Versionen verhindern die gesamte Übernahme. Individuelle Texte und Objektnamen bleiben erhalten (#233, 22.12.2026). |

### 4.3 Projekte

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-301 | Projekte mit Name, Zeitraum, Phase und Team anlegen | M | Start- und Enddatum werden zuverlässig gespeichert; Enddatum vor Start wird abgelehnt |
| FA-302 | Einem Projekt Schaltschränke zuweisen | M | Das Projekt zeigt nur seine Schaltschränke; die globale Struktur zeigt alle |
| FA-303 | Bei Abnahme den Stand der Schaltschränke als Revision übernehmen | M | Nach Abnahme ist die Revision in der globalen Struktur sichtbar |
| FA-304 | Ein Schaltschrank ist zur selben Zeit höchstens in einem aktiven Projekt | S | Zweite Zuweisung wird mit Hinweis auf das andere Projekt verhindert. Aktiv ist ein Projekt, bis es abgeschlossen wird; Abschliessen gibt seine Schaltschränke frei (geklärt am 8.12.2026) |

### 4.4 Vorlagen und Kataloge

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-401 | Vorlagen der «Definition AT Funktionen» pflegen: Basis- und optionale Objekte, Platzhalter | M | Vorlage AaaPueNN zeigt 9 Basis- und 5 optionale Objekte (Master V2.2.3, geklärt am 8.12.2026) |
| FA-402 | Kataloge versionieren: Vorlagen, B2, B3, B4, Anlageart-Bereiche | M | Master V2.2.3 ist die aktuelle Version; der Stand aus Projekt B015 ist als ältere Version vorhanden |
| FA-403 | Neue Katalogversion veröffentlichen | M | Nur Bauherr/MTE; veröffentlichte Versionen sind unveränderlich |
| FA-404 | B4-Einträge als «auslaufend» markieren | M | Auslaufende Einträge sind für neue Geräte nicht wählbar; bestehende Geräte erscheinen in der Liste «Ersatz nötig» |
| FA-405 | Veraltete Feldgeräte erkennen und Update vorschlagen | M | Nach Vorlagenänderung zeigt das Projekt «n Geräte veraltet» und pro Gerät die Unterschiede; Übernahme nur bewusst |
| FA-406 | B4-Antrag für eine fehlende Kombination stellen | M | Antrag mit Anlageart, Anlageteil, Apparat, Begründung; Gerät bleibt Entwurf mit Markierung «wartet auf B4-Freigabe» |
| FA-407 | B4-Antrag entscheiden | M | Freigabe erzeugt eine neue B4-Version. Eine Ablehnung verlangt die Umstellung des Geräts. Ungültige R00/Z00 aus alten Anträgen können nur abgelehnt werden (#242). |
| FA-408 | Einheit pro analogem Objekt in der Vorlage | M | Vorlage AaaTemNN AI01 hat Einheit °C |
| FA-409 | Projektvorlage aus einer Katalogvorlage ableiten und anpassen: Objekte entfernen, hinzufügen, Werte ändern | M | Planer leitet AaaVerNN ab, entfernt AV01 und AI01; neue Geräte des Projekts mit dieser Variante haben diese Objekte nicht |
| FA-410 | Mehrere Varianten derselben Vorlage pro Projekt | M | Im Projekt gibt es AaaVerNN (Katalog) und AaaVerNN · Variante 2; jedes Gerät nutzt genau eine |
| FA-411 | Projektvorlage für einen Apparat, den der Katalog nicht kennt (z. B. aus KBOB oder ETH-BACnet-Code), mit B4-Antrag | M | Vorlage R01Ulh mit eigenen Objekten; der B4-Antrag für Apparat «Ulh» liegt bei MTE; MTE nimmt an oder nennt einen Ersatz |
| FA-412 | Projektvorlagen wirken nur im eigenen Projekt. Planer (Phase 3) und Unternehmer (Phase 5) legen sie an und ändern sie wie Feldgeräte; Bauherr/MTE darf alles. Änderungen gelten für die Geräte wie ein Vorlagen-Update (FA-405) | M | Eine Änderung an der Projektvorlage ändert keine Geräte anderer Projekte und nicht den Katalog; Geräte des Projekts zeigen «veraltet» mit Unterschied |
| FA-413 | Neuere Katalogversion einer Basisvorlage anzeigen, nicht automatisch übernehmen | M | Nach Veröffentlichung einer neuen AaaVerNN zeigt die Projektvorlage «Basis veraltet» mit Unterschied; Übernahme nur bewusst |

### 4.5 Feldgeräte und BACnet-Objekte

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-501 | Feldgerät in Stufen erstellen: Controller, Anlage, Anlageteil, Apparat, Vorlage | M | Jede Stufe zeigt nur, was B4 für die vorherige Auswahl erlaubt |
| FA-502 | Position NN vorschlagen, änderbar 01–99 | M | Nach R02Vtl13 schlägt das System Vtl14 vor; eine manuell gewählte Nummer wird übernommen, wenn der Name eindeutig bleibt |
| FA-503 | Live-Vorschau aller Objektnamen vor dem Anlegen | M | Vorschau zeigt Name, Typ, Description und NC jedes Objekts |
| FA-504 | Optionale Objekte pro Feldgerät ein- und ausschalten | M | Ausschalten entfernt das Objekt aus Liste und Export; Einschalten stellt es wieder her |
| FA-505 | Text-Individuell pro Feldgerät, Überschreiben pro Objekt | M | «1-146» am Gerät erscheint in allen Descriptions des Geräts |
| FA-506 | Felder pro Objekt überschreiben: Text-Fix, Zustandstext, NC, Alarm/Definition, GMS sichtbar | M | Überschriebene Felder sind markiert und zeigen den Vorlagenwert |
| FA-507 | Eigene BACnet-Objekte ausserhalb der Vorlage anlegen | M | Eigene Objekte sind als Abweichung markiert und freigabepflichtig |
| FA-508 | Platzhalter der Vorlage pro Gerät ausfüllen | M | `High_Limit = ???` wird zu `High_Limit = 150°C`; offene Platzhalter sind gelistet |
| FA-509 | Feldgerät ohne Spezifikation anlegen | M | Spezifikation darf bis zur Abnahme Phase 5 leer bleiben |
| FA-510 | BMK pro Feldgerät, optional pro HW-Objekt | M | Gerät R01Vtl01 trägt BMK 1020Y2 |
| FA-511 | Bemerkung pro Objekt | M | Bemerkung erscheint im B5-Export in Spalte AT |
| FA-512 | Feldgerät duplizieren mit nächster Position | M | Duplikat von R03Vtl14 wird R03Vtl15 mit allen Abweichungen |
| FA-513 | Feldgerät und eigene Objekte löschen | M | Löschen ist nur im bearbeitbaren Status möglich und wird protokolliert |
| FA-514 | Massenbearbeitung über mehrere Objekte | S | Mehrere Objekte markieren und ein Feld (z. B. GMS sichtbar) gemeinsam setzen |

### 4.6 Ansicht, Suche und Bearbeitung

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-551 | Explorer: Baum Gebäudegruppe → Schaltschrank → Controller → Anlage mit Zählern | M | Jeder Knoten zeigt Anzahl Feldgeräte und Objekte |
| FA-552 | Objektliste pro Controller mit Filter nach Typ, Anlage, Zuständigkeit, Abweichung, Fehlern | M | Filter und Suche liefern bei 20'000 Objekten in unter 1 s ein Ergebnis |
| FA-553 | Zähler pro Objekttyp und HW-Punkte pro Controller | M | Anzahl Objekte pro Typ und Summe der HW-Punkte pro Typ; Referenz AAA: 245 AV, 41 DO, 90 DI. Zeile 14 im Excel-Blatt AAA zählt zu wenig, weil die Formeln nur bis Zeile 819 reichen; BAA und CAA stimmen bis auf die Doppelmarkierung BI/BV bei SgkSig BV01 |
| FA-554 | Inline-Bearbeitung mit Entwurfsstand und «Alle speichern» | M | Geänderte Felder sind markiert; Sammelspeichern validiert alles; Verlassen mit offenen Änderungen fragt nach. Ungespeicherte Eingaben liegen ausschliesslich im Arbeitsspeicher des offenen Tabs. Keine dauerhafte Kopie oder Wiederherstellung nach Sitzungsende oder Neustart (#182) |
| FA-555 | Vorlagen-Bibliothek mit Suche und Kategorie-Filter | M | Suche «Pumpe» findet AaaPueNN, AaaPue01, SpaPueNN |

### 4.7 Freigabe, Revisionen und Nachvollziehbarkeit

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-701 | Statusübergänge pro Controller gemäss Kapitel 2.4 | M | Unzulässige Übergänge sind nicht möglich, auch nicht über die API |
| FA-702 | Einreichen nur ohne blockierende Prüffehler | M | Ein Controller mit Doublette kann nicht eingereicht werden |
| FA-703 | Revisionsstände benennen, vergleichen, exportieren | M | Vergleich Rev. A gegen Rev. B zeigt hinzugefügte, entfernte und geänderte Objekte |
| FA-704 | Audit-Log jeder Änderung mit Wer, Wann, Alt, Neu | M | Für jedes Objekt ist die vollständige Änderungshistorie abrufbar |
| FA-705 | Kommentare an Controller, Feldgerät und Objekt | S | Prüfer kann ein Objekt kommentieren; Ersteller sieht offene Kommentare |
| FA-706 | Sperre pro Feldgerät inklusive seiner BACnet-Objekte. Sie entsteht automatisch, sobald jemand in ein Feld des Geräts oder eines seiner Objekte klickt, ohne eigenen Knopf. Ein Heartbeat hält sie; sie fällt beim Verlassen des Geräts, beim Schliessen des Tabs oder nach 2 Minuten Inaktivität. Solange ein ungespeicherter Entwurf (FA-554) am Gerät offen ist, bleibt die Sperre auch beim Verlassen des Geräts bestehen; sie fällt dann beim Speichern oder Verwerfen, beim Schliessen des Tabs oder nach 2 Minuten Inaktivität (geklärt am 9.12.2026) | M | Zweite Person sieht innert 1 s «wird bearbeitet von …», das Gerät nur lesend und kann nicht speichern, auch nicht über die API |
| FA-707 | Live-Updates: jede gespeicherte Änderung an Gebäudegruppe, IWS-Code, Schaltschrank, Anlage, Raum, SPS-Controller, MS/TP-Gerät, Feldgerät, BACnet-Objekt, Status, Katalog oder Kommentar erscheint bei allen Berechtigten ohne Neuladen. Massenänderungen (z. B. neuer IWS-Code benennt alle Objekte um) kommen als ein Ereignis, nicht als eines pro Objekt | M | Ändert A den Namen von Gebäudegruppe 228, sieht B ihn innert 1 s im Explorer; nach einem Verbindungsunterbruch holt der Client verpasste Änderungen nach |
| FA-708 | Konflikt mit eigenem Entwurf: ändert jemand ein Feld, das ich ungespeichert im Entwurf habe (FA-554), wird es als Konflikt markiert | M | Beim «Alle speichern» muss ich pro Konflikt wählen: meinen Wert oder den neuen; nichts wird still überschrieben |

### 4.8 Prinzipschema im Projekt

Erste Lieferung gemäss Entscheiden vom 26.12.2026 und [#247](https://github.com/besart951/infralink/issues/247). Der [Prüfnachweis](prinzipschema-pruefung.md) beschreibt die Bedienung und die Gegenproben. Das Prinzipschema ergänzt die bisherige Projektbearbeitung. Die offizielle Anlagedatenbank und die Excel-Referenz bleiben führend. Planrevisionen mit automatischem Abgleich, zusätzliche Firmenstandards, direkte SPS-Integration, Inbetriebnahme und Kalkulation folgen getrennt.

| ID | Anforderung | Prio | Akzeptanzkriterium |
| --- | --- | --- | --- |
| FA-801 | PDF als Planungsstand im Projekt führen | M | Auch ohne Schrank, Anlage oder SPS bearbeitbar. Das Original bleibt unverändert. Gleiche Projekt-, Phasen- und Leserechte wie bei Projektvorlagen. Geschlossene Projekte sind lesend. |
| FA-802 | Lokale Erkennung mit Fundstellen | M | Texte, Symbole und Vektoren im Plan ergeben prüfbare Vorschläge mit Seite und Position. Legende und Plankopf liefern keine Geräte. Unlesbare oder fehlende Symbole lassen sich manuell ergänzen. Keine externe Übermittlung oder Nutzung als Trainingsdaten. |
| FA-803 | Planräume, Luftmengen und Regelzonen bearbeiten | M | Pro Planraum mit Reglern eine editierbare Regelzone vorschlagen. Geräte lassen sich umgruppieren. Räume ohne Regler zählen für die Bilanz. Zuluft und Abluft separat mit der jeweiligen Zentralangabe vergleichen. Fehlende Werte bleiben offen. Keine automatische Nummerierung als Rnn oder Znn. |
| FA-804 | Plan, Liste und Eigenschaften synchron halten | M | Auswahl in Plan oder Liste zeigt das gleiche Gerät. Positionen verschieben, korrigieren, ergänzen und Fehlfunde verwerfen. Alternative zur Ziehbewegung, Zoom und Tastaturbedienung. Entwürfe nach FA-554, gemeinsames Speichern mit Versionsschutz, Änderungsprotokoll und Aktualisierung nach FA-704 und FA-707 bis FA-708. |
| FA-805 | Vorläufige BMK und Hardwarebilanz getrennt führen | M | Signalart, Kommunikation und die Herkunft je Position separat ausweisen. Je Planposition die geschätzten Anzahlen DO, AO, DI und AI von Hand eintragen. Leer bedeutet unbekannt. Keine Ableitung aus Signal, Name oder Vorlage. Bestätigte I/O getrennt aus den HW-Angaben der tatsächlichen Objekte nach PR-20 zählen. Die Plan-BMK ändert keine Ausführungsdaten. |
| FA-806 | Einzelne Positionen nach Vorschau ausdrücklich übernehmen | M | Vorhandenes Feldgerät im Projekt nur verknüpfen oder an bestehender Anlage und SPS aus einer freigegebenen Vorlage anlegen. Objektvorschau, Rechte, Namensschema, B4 und Status gelten auch beim Speichern. Die Planposition zeigt Bestätigungsart, Zeitpunkt und bestätigende Person im Mandanten. Wiederholung, veraltete Vorschau oder Konflikt erzeugen keine Dublette und keinen Teilbestand. |
| FA-807 | Markierten Plan und Listen bereitstellen | M | Beschriftetes PDF und Excel-Planungsausgabe beziehen sich auf denselben gespeicherten Stand. Geräte, Anlagenbezug, Räume, Regelzonen, Luftmengen, BACnet-Datenpunkte, I/O und Klärfälle sind zuordenbar. Unbestätigte Vorschläge bleiben aus B5 und EDE ausgeschlossen. |
| FA-808 | Eine Planverknüpfung ausdrücklich lösen | M | Nach Rückfrage nur die gewählte Zuordnung entfernen. Das gilt auch für Geräte aus einer Neuanlage. Das Feldgerät und alle BACnet-Objekte bleiben erhalten. Die Planposition kann neu zugeordnet werden. Projektberechtigung, Versionsschutz, Änderungsprotokoll und Live-Aktualisierung gelten wie bei FA-804. |

### 4.9 Planreihen und Revisionen

Entscheide vom 26.12.2026 zu [#255](https://github.com/besart951/infralink/issues/255), [ADR 0011](adr/0011-planrevisionen.md). Die Fassung einer Zeichnung und eine technische Abnahme der SPS sind unabhängig. FA-801 bis FA-808 gelten weiterhin.

| Nr. | Anforderung | Priorität | Abnahmekriterium |
| --- | --- | --- | --- |
| FA-809 | Planreihe je Projekt mit benannten Revisionen | M | Beim Upload Plannummer, Titel, Gewerk und Index soweit erkennbar vorschlagen. Der Benutzer bestätigt eine neue Reihe oder ordnet eine neue Revision ausdrücklich zu. Der bisherige Stand bleibt aktuell. Beliebige Paare einer Reihe lassen sich lesen und vergleichen. Keine Ableitung einer offiziellen Anlagenummer. |
| FA-810 | Positionen abgestuft vergleichen | M | Nur eine beidseitig eindeutige Plan-BMK bei gleicher Geräteart vorauswählen. Typ, Raum und Lage helfen bei Vorschlägen. Doppelte, widersprüchliche und fehlende Merkmale erfordern eine Entscheidung. Geänderte, neue und fehlende Symbole mit Fundstellen und betroffenen Objekten zeigen. |
| FA-811 | Korrekturen mit Quellwerten abgleichen | M | Quelle A, Bearbeitung A und neue Angaben je Feld vergleichen. Unveränderte Quellen behalten die gewählte Korrektur. Bei Konflikten alte Korrektur, neue Angabe oder eigenen Wert wählen. Räume, Zonen, Schätzungen und bestätigte Zuordnungen schützen. Fehlende Position im neuen Plan markieren, anderem Treffer zuweisen, Entfall bestätigen oder offen zurückstellen. Kein Gerät löschen. |
| FA-812 | Aktivierung mit Bestätigung und Versionsschutz | M | Nur mit bestehendem Schreibrecht. Ausgewählte Korrekturen und Zuordnungen übernehmen, vor dem Wechsel beide Versionen kontrollieren. Zurückgestellte Fälle bleiben bearbeitbar. Archivierung und Aktivierung erfolgen gemeinsam mit Audit und Live-Meldung. |
| FA-813 | Historische Fachdaten erhalten | M | Beim Archivieren Geräte, BMK, Verknüpfungen, Vorlagenversion, Objekte und Hardware zum Plan sichern. Historische Ausgaben nutzen diesen Stand. Heutige Werte getrennt anzeigen. |
| FA-814 | Ein Gerät an mehreren Fundstellen | M | Nur explizit bestätigte Zuordnungen teilen eine Geräte-ID. Alle berechtigten Fundstellen aufrufen, Widersprüche prüfen, nur aktuelle Planrevisionen projektweit zählen. Der Entfall einer Fundstelle berührt andere nicht. |

### 4.10 Engineering und Abnahme

Die verbindlichen Entscheide zu [#256](https://github.com/besart951/infralink/issues/256) werden etappenweise umgesetzt. Die erste Lieferung gemäss Kapitel 4.8 bleibt Grundlage. Die Planung ergänzt B5. Ohne bestätigte Quelle entstehen keine verbindlichen Bezeichnungen, Signale, Preise oder Prüfkriterien.

| Nr. | Anforderung | Priorität | Abnahmekriterium |
| --- | --- | --- | --- |
| FA-815 | Beschriftungsprofile versionieren und anhand einer freigegebenen Quelle prüfen | M | Profile je Mandant, Zweck und Geltung mit Quelle, Reihenfolge, Trennzeichen, Stellenzahl und Pflichtangaben pflegen. Vorschau mit einem konkreten Gerät bereitstellen. Vor Veröffentlichung Quelle und Berechtigung prüfen. Frühere Fassungen bleiben unveränderlich. Mehrere Beschriftungen dürfen zum selben Gerät gehören. Die offizielle Namensbildung des Bauherrn und die B5-Referenz schützen. Keine Regel aus einem vermuteten Beispielprofil ableiten. |
| FA-816 | SPS-Module und einzelne Hardwarepunkte manuell belegen | M | Modul, Steckplatz, Kanalarten, Kapazitäten, Klemmen, Anschlussbezeichnung und Reserve am Controller pflegen. AP–AS je Objekt als verbindlichen Bedarf auflösen. BO01 mit DO und DI sowie MI01 mit drei DI einzeln zuweisen. Doppelbelegung, unpassenden Typ und fremde Objekte serverseitig ausschliessen. Freie, belegte, fehlende und reservierte Anschlüsse samt Export. Keine automatischen Belegungsvorschläge in dieser Lieferung. |
| FA-817 | Funktionsbibliothek und projektspezifische Funktionsbeschriebe erstellen | M | Versionierte wiederverwendbare Bausteine mit Parametern, Fachquelle, Gerätereferenzen, Prüfschritten und Freigabe führen. Beschrieb aus gewählten Bausteinen zusammensetzen, individuelle Texte und Parameter bearbeiten, fehlende Angaben kennzeichnen. Bestätigte Datenpunkte verknüpfen und Änderungen vergleichen. Word und PDF aus demselben gespeicherten Stand ausgeben und wieder öffnen. Keine erfundenen Sollwerte, Strategien oder Alarme. |
| FA-818 | Herstellerneutrales Übergabepaket je SPS und Revision ausgeben | M | Geräte, BACnet-Objekte, I/O, Signale, Bereiche, Alarm- und Meldeklassen, Anschlüsse, Funktionsbeschriebe und offene Fälle in XLSX und CSV bereitstellen. Übergabestand reproduzieren, Revisionsänderungen ausweisen. Fehlende Informationen als offen kennzeichnen. B5 und EDE-Prüfausgabe getrennt erhalten. Beide Formate unabhängig einlesen und mit den gespeicherten Fachwerten vergleichen. Keine direkte SPS-Kommunikation oder Zusage eines Herstellerimports. |
| FA-819 | Freigegebene Artikel mit Zubehör und revisionsbezogenem Materialauszug verbinden | M | Hersteller, Typ, Nummer, Einheit, Datenblatt, Lieferant, Preisreferenz, Zubehör und freigegebene Alternativen katalogisieren. Mehrere Artikel mit Geräten und Modulen verbinden. Geschätzte, bestätigte und manuelle Mengen trennen. Nur explizite Zuordnungen zählen, Doppelzählungen über Pläne ausschliessen. Materialliste ausgeben, eingefrorene Stände und Mehr- und Mindermengen vergleichen. Keine Bestellungen oder Lagerführung. |
| FA-820 | Firmeninterne Preislisten, Projektkalkulation und Offerten schützen | M | Versionierte Preis- und Leistungslisten mit Gültigkeit und Excel-Import. Material, Rabatt, Zeit je Gerät, Punkt oder Funktion und Stundenansätze je Tätigkeit. Projektüberschreibungen, Zuschläge, Reserven und Marge. Vereinfachtes Budget und detaillierte Kalkulation mit offenen Preisen, Standvergleich, Nachträgen und Offerten in wählbarer Detailtiefe. Preisquellen nachvollziehbar halten. Firmengrenzen serverseitig über API, Live-Daten, Protokoll und Exporte schützen. Bauherr erhält ausschliesslich explizit freigegebene Offertendaten. Keine ERP-Verbindung. |
| FA-821 | Mobile Inbetriebnahmeprotokolle aus geprüften Projektdaten erzeugen | M | Je Controller und Revision Prüfpunkte aus Geräten, Hardware, BACnet und Funktionsprüfungen ableiten. Geräte- und einzelne Anschlussprüfungen unterscheiden. Vor Ort manuell prüfen. Ergebnis, Kommentar, Foto, verantwortliches Konto, Zeit und Nachprüfung mit Verlauf führen. Tablet und Smartphone im Browser prüfen. PDF und Excel je Prüfstand ausgeben und wieder öffnen. Keine automatische Prüfung oder direkte Anlagenkommunikation. |
| FA-822 | Mängel und Restarbeiten in die technische SPS-Abnahme einbeziehen | M | Freigegebene Prüfkriterien, Einstufung, Zuständigkeit, Frist und Nachprüfung mit Historie führen. Kritische offene Mängel sperren die Abnahme. Wesentliche brauchen Behebung oder einen zulässigen, begründeten Bauherrenentscheid. Geringfügige Restarbeiten brauchen Frist und Zuständigkeit. Hinweise sperren die Abnahme nicht. Serverseitig in den bisherigen Statusübergang integrieren. Frühere Fachregeln und alleinige Berechtigung des Bauherrn erhalten, Restarbeiten nach Abnahme nachverfolgen. |
| FA-823 | Programmierte BACnet-Instanzen gegen einen bestätigten SPS- oder Engineering-Auszug abgleichen | M | Vorschau mit Fundstellen. Nur gleiche Device Instance, gleicher Objekttyp und exakt gleicher vollständiger Object Name ohne Widerspruch sind gemeinsam übernehmbar. Abweichende Namen oder bereits belegte eigene Nummern einzeln mit Begründung klären. Quelle, Stand, Prüfsumme, Zuordnung und Bearbeitung nachweisen. Fremde Geräte, widersprüchliche Paare und unklare Fälle offen lassen. PR-12, FA-104, FA-704 und FA-706 gelten auch bei der Sammelübernahme. |
| FA-824 | Versionierten EDE-Vorschlag zur kontrollierten Übergabe führen | M | Genau vier CSV-Dateien je Controller, Formatstand, Device Instance, nachgewiesene Zuordnungen und Prüfsummen. Berechtigte Projektbearbeiter bereiten die Lieferung vor. Nur die Bauherrschaft gibt den eigenen EDE-Prüfstand ausdrücklich frei. Bei vorhandener SPS-Revision den Bezug ausweisen. Die Bestätigung des Zielformats (OP-02) und der Nachweis des Imports (T-12) bleiben separat. |
| FA-825 | GMS-Rückauszug mit dem freigegebenen EDE-Prüfstand vergleichen | M | Bauherr/MTE vergleicht den unabhängigen GMS-Auszug mit der freigegebenen Lieferung. Abweichungen je Objekt im Dialog, einschliesslich Zustandsreihenfolge und Einheiten. Lokale Probe und externer Nachweis getrennt. Nur Ergebnis mit Zuordnung zum Stand, Prüfsummen, Bearbeitung und geschütztem Nachweisverweis behalten. Keine GMS-Rohdatei speichern. |
| FA-826 | Pilotprotokoll je Projekt und Schrank | M | Bauherr/MTE führt getrennte lokale Proben und echte Pilotaufträge mit Umfang, Rollen, Quellständen, Kontrollkopie und Rückfallweg. Offene Zuordnungskonflikte mit IH-Koordination klären. Abbruch, Rückfall und begründete Wiederaufnahme bleiben im Verlauf. Keine automatische Stammdatenänderung oder Produktivumschaltung. |
| FA-827 | Abnahmereife im Pilotprotokoll belegen | M | Jede Voraussetzung als offen, lokal geprüft, extern bestätigt oder nicht bestanden ausweisen. Stand, Zuständigkeit, Nachweis und Nachtest bleiben nachvollziehbar. Keine positive Gesamtbewertung bei fehlenden Pflichtnachweisen. B5, Stammdaten und Makros getrennt beurteilen. Keine automatische Umstellung. |

Für FA-821 ist die gespeicherte SPS-Übergabe die Prüfbasis. Die Ergebnisse pro Prüfpunkt ergänzen das Protokoll, ohne frühere Prüfstände oder B5-Daten zu ändern. Ein leerer Prüfpunkt ist ungeprüft. Die Prüfenden begründen eine Blockade oder ein negatives Ergebnis. Der Verlauf einschliesslich Fotos folgt den Rechten der Übergabehistorie. Im aktuellen Projekt prüfen Planer im Entwurf, Unternehmer in der Ausführung und die Bauherrschaft auch zur Abnahme und Nachprüfung ([ADR 0018](adr/0018-pruefprotokolle.md)).

Bei der technischen Abnahme (FA-822) gibt die Bauherrschaft die Prüfbasis und die erforderlichen Prüfarten für jede Abnahmerevision ausdrücklich frei. Die Freigabe der abgenommenen SPS bleibt beim Nachweis. Wer eine weitere Revision öffnet, führt offene Mängel weiter. Bis zur erneuten Freigabe der Prüfkriterien ist die nächste technische Abnahme gesperrt. Eine Folgefreigabe bezieht sich auf den letzten Abnahmenachweis. Fehlt dieser Bezug nach einer Abnahme in älteren Einträgen, müssen die Kriterien erneut bestätigt werden. Frühere Einzelentscheide gelten nur für die damalige Kriterienfassung (#281). Zu jedem geforderten Punkt braucht es einen Befund. Auch ausserhalb des Pflichtumfangs werden «Nicht bestanden» und «Blockiert» einzeln beurteilt. Ein neuer Stand erledigt keinen offenen Mangel. Die bisherige B5-Prüfung beim Einreichen bleibt bestehen. Ein reiner B5-Ablauf ohne benannten Prüfstand im aktiven Projekt, Inbetriebnahme oder Mängel führt die bisherige Abnahme fort. Die technische Entscheidung und der Stand der Restarbeiten gehören zur Abnahmerevision ([ADR 0019](adr/0019-technische-abnahme.md)).

Die spätere Erweiterung um Herstellerimporte, Vorschläge aus freigegebenen Modulkatalogen, Dokumentenimport und ERP ist getrennt geplant. Automatisierte Anlagenprüfungen sind separat zu klären. OP-02 bleibt offen.

## 5 Prüfregeln und Validierung

Das System prüft bei jedem Speichern und zeigt Fehler direkt am betroffenen Feld. **Blockiert** verhindert Speichern oder den genannten Statusübergang; **Warnung** wird angezeigt und beim Prüfen durch den Bauherrn sichtbar, verhindert aber nichts.

| ID | Regel | Wirkung | Quelle |
| --- | --- | --- | --- |
| PR-01 | BACnet Object Names einschliesslich Device Names sind im BACnet-Netz eindeutig. InfraLink prüft den Arbeitsstand über alle Controller und Projekte eines Mandanten. | Blockiert Speichern | Excel «Doublettenkontrolle», KBOB 5.3.3 |
| PR-02 | Object Name entspricht dem Namensschema des Mandanten (Kapitel 3.4), kein Teil leer | Blockiert Speichern | Fehler `B015_228__AAA_…` im Referenzprojekt |
| PR-03 | Description höchstens 250 Zeichen, keine Zeilenumbrüche | Blockiert Speichern | RE-Entscheid, Nummerierungskatalog 3.1 |
| PR-04 | Bezeichnung von Schaltschrank und Anlage höchstens 40 Zeichen, keine Zeilenumbrüche | Blockiert Speichern | Nummerierungskatalog 3.1 |
| PR-05 | Bezeichnung ohne Punkt und Komma | Warnung | Nummerierungskatalog 3.1 («wenn möglich») |
| PR-06 | Kombination Anlageteil + Apparat ist in B4 für den Anlageart-Bereich definiert | Nicht wählbar; bei Import oder offenem Antrag: blockiert Einreichen | Abgleich\_Hierarchie B4, RE-Entscheid |
| PR-07 | Verwendeter B4-Eintrag ist auslaufend | Warnung, Eintrag in Liste «Ersatz nötig» | RE-Entscheid |
| PR-08 | Anlagenummer 7-stellig, keine Stelle 0 (ausser Medienschrank-Anlage xxx 6500), Anlageart in einem gültigen Bereich | Blockiert Speichern | Nummerierungskatalog 3.1, 4 |
| PR-09 | Schaltschrank-Nr. eindeutig pro Gebäudegruppe; Device Instance eindeutig im Mandanten | Blockiert Speichern | Nummerierungskatalog 2.3, RE-Entscheid |
| PR-10 | IP-Adresse, Subnetz und Gateway sind gültige IPv4-Adressen; Gateway liegt im Subnetz | Ungültig: blockiert; Gateway ausserhalb: Warnung | MTE |
| PR-11 | IP-Adresse eindeutig im Mandanten | Warnung | MTE |
| PR-12 | Objekttyp + Adresse eindeutig pro Feldgerät; Typ + Instanznummer eindeutig pro Controller | Blockiert Speichern | Voraussetzung EDE-Export |
| PR-13 | Ref.Obj. verweist auf ein vorhandenes Objekt desselben Feldgeräts. Nennt die Vorlage Alternativen («AO01/BO01»), übernimmt das Feldgerät die vorhandenen, und mindestens eine muss vorhanden sein (Referenzliste 228 1111 00: TL01 eines Ventils mit AO01 verweist auf AO01) | Blockiert Speichern | Excel Spalte AM |
| PR-14 | Zustandstext stammt aus B2; Meldeklasse existiert in B3; bei NC-Objekten ist die Adresse die Meldeklasse (NC007 = 7) | Blockiert Speichern | Beilagen B2, B3 |
| PR-15 | Keine offenen Platzhalter (`???`) | Blockiert Einreichen Phase 5 | Vorlagen mit 110 Grenzwert-Platzhaltern |
| PR-16 | Pflichtfelder Phase 3: Anlage, Anlageteil, Apparat, Position, Vorlage, Raum-Nr. am Feldgerät bei Anlageteil R/Z. Aus dem Befund direkt zur einzeln editierbaren Nummer. «Alle speichern» behält Text-Individuell und Objektnamen bei (#231). | Blockiert Einreichen Phase 3 | MTE |
| PR-17 | Pflichtfelder Phase 5: Kopfdaten des Controllers (Description, Location, IP, Subnetz, Gateway); Lieferant, Fabrikat und Typ für Feldgeräte mit HW-Punkten; BMK am Feldgerät oder an jedem HW-Objekt (FA-510) | Blockiert Einreichen Phase 5 | MTE |
| PR-18 | Abweichungen von der Vorlage (überschriebene Felder, eigene Objekte) und Projektvorlagen mit ihren Unterschieden zur Katalogvorlage (entfernte, hinzugefügte, geänderte Objekte) | Warnung; beim Prüfen einzeln zu bestätigen, eine Projektvorlage einmal für alle ihre Geräte | RE-Entscheid, geklärt am 9.12.2026 |
| PR-19 | Feldgerät basiert auf veralteter Vorlagenversion | Hinweis mit Update-Vorschlag | RE-Entscheid |
| PR-20 | HW-Punkte als ganze Anzahl ≥ 0 pro Typ (DO, AO, DI, AI); mehrere Typen pro Objekt erlaubt, z. B. BO01 Freigabe DO 1 + DI 1, MI01 Betriebswahl DI 3 | Blockiert Speichern | Excel Spalten AP–AS, Referenzliste 228 1111 00 |
| PR-21 | Ein SPS-Controller gehört zu einem Schaltschrank | Blockiert Speichern | MTE |
| PR-22 | Planposition, Planraum und Regelzone bleiben bis zur fachlichen Zuordnung eigenständig. Auch nach Verknüpfung darf eine Plankorrektur keine vorhandenen Geräte oder Stammdaten verändern. | Blockiert unzulässige Übernahme | FA-801 bis FA-808 |

## 6 Import und Export

Jeder Import zeigt vor der Übernahme einen Prüfbericht mit neuen, geänderten und fehlerhaften Datensätzen. Fehlerhafte Datensätze werden markiert übernommen, nicht verworfen. Jeder Export ist reproduzierbar: derselbe Revisionsstand ergibt dieselbe Datei.

### 6.1 Import Anlagedatenbank

Die Anlagedatenbank bleibt für die importierten Stammdaten führend. Der lokale Pilot prüft die Übergabe und eine Wiederholung ohne Produktivumstellung (Entscheid vom 20.12.2026, #145).

Der Prüfbericht gilt für die geprüfte Datei und den angezeigten Änderungsstand im Mandanten (FA-202, #234). Wechselt die Datei, ändert sich der Umfang der Übernahme oder wurde ein zu ändernder Datensatz inzwischen bearbeitet, wird nichts geschrieben. Vor der Übernahme ist eine neue Prüfung erforderlich.

Quelle ist das Blatt «Anlagen aktiv» (aktuell 4'259 Schaltschränke, 7'263 Anlagen), geliefert als Excel-Datei (.xlsx) (geklärt am 8.12.2026).

| Spalte | Ziel |
| --- | --- |
| IWS | IWS-Code, n:m zur Gebäudegruppe aus der Schaltschrank-Nr. |
| Schaltschrank\_Nr | Schaltschrank-Nr. (z. B. 228 1111 00, Medienschrank 228 6500.01) |
| Schaltschrankbezeichnung | Bezeichnung Schaltschrank |
| R\_Nr\_S | Raum-Nr. Schaltschrank |
| Anlage\_Nr | Anlagenummer |
| Anlagebezeichnung | Bezeichnung Anlage |
| R\_Nr\_AN | Raum-Nr. Anlage |
| Anlageteil, Bemerkung, Bemerkung\_AN | Bemerkungsfelder |
| HWDP\_SK | Bemerkung; HW-Datenpunkte werden immer am BACnet-Objekt geführt |

Importierte Datensätze sind «bestätigt». Ein erneuter Import gleicht ab: neue Anlagen werden ergänzt, geänderte Bezeichnungen übernommen, eine provisorische Nummer, die nun in der Anlagedatenbank steht, wird bestätigt. Datensätze, die in InfraLink verwendet werden und im Import fehlen, werden nicht gelöscht, sondern gemeldet. Sonderfälle wie «xxx 0000 00 Kein Elektroschema im Archiv FZAG» und «Pseudo SK» werden importiert und als solche markiert. Eine Schaltschrank-Nr. mit 0000 ist nur als markierter Sonderfall zulässig. Eine Anlagenummer mit einer Stelle 0 wird mit Hinweis auf PR-08 markiert übernommen. Unlesbare Nummern und Anlagen einer fremden Gebäudegruppe erscheinen mit Zeilennummer als Fehler im Prüfbericht. Eine Anlage, die in InfraLink unter einem anderen Schaltschrank liegt, wird nicht verschoben, sondern gemeldet. Die Bemerkungen aus der Anlagedatenbank werden getrennt von der eigenen Bemerkung in InfraLink geführt; der Import ändert nur seine (geklärt am 8.12.2026).

### 6.2 Import bestehender B5-Dateien

Pro Datei werden alle Blätter «Projekt Controller …» gelesen:

- FA-205, FA-209, PR-02, T-02 (#243) prüfen die Identität jedes Projektblatts, auch MS/TP. Der Device Name in C4 folgt aus IWS, Gebäudegruppe, erster Anlage des Schaltschranks in C3 und der GA-Kennung in C2. Die fertige Liste verwendet Q15–Q17, die beschriftete Mastervorlage V2.2.3 C16–C18. Widersprüche zwischen parallelen Köpfen, im Kopf oder in wiederholten IWS- und Gebäudeblöcken sperren die Übernahme. Fehlt allein der berechnete C4-Wert, zeigt der Prüfbericht die Ableitung. Die Quellnamen einzelner Feldgeräte und Objekte bleiben separat behandelt.
- FA-207, PR-17 (#243) behandeln reine Vorlagenangaben wie «(B-PAT)», «(B-PAT) / Bez. Anlagendatenbank» und «???» als fehlend. Sie dürfen vorhandene Kopfdaten nicht überschreiben. Leere SPS-Angaben in C6 bis C10 erscheinen vor der Übernahme als Hinweise auf die Prüfung in Phase 5. C6 eines MS/TP-Blatts benennt das Busgerät. C7 eines Busblatts ändert den SPS-Einbauort nie. Abweichungen sind in der Vorschau sichtbar. Eine freie Ortsangabe wie «UG01» bleibt erhalten.
- Kopf: GA-Gerät, Schaltschrank-Nr., Device Name, Instance, Description, Location, IP, Subnetz, Gateway und VLAN bei ausdrücklich beschriftetem Feld im Kopf. Alle Angaben auf SPS- und MS/TP-Blättern einer SPS gehören zu derselben VLAN-ID. Gleiche Werte werden zusammengeführt, widersprüchliche Werte im Prüfbericht gesperrt. Ohne VLAN-Feld bleibt der vorhandene Wert erhalten. Beim Export bleibt die Kopfstruktur der fertigen Excel-Referenz ohne zusätzliche VLAN-Zeile unverändert (#226). IWS-Code, Gebäudegruppe und Anlageart aus Q15–Q17
- Zeilen ab 19: eine Zeile ohne Objekttyp-Endung ist ein Feldgerät, eine mit Endung `_AI01` … `_TL99` (NC dreistellig, z. B. `_NC007`) ist ein BACnet-Objekt; «Optional»-Kopfzeilen gehören zum vorangehenden Feldgerät
- Anlageteil, Apparat und Position aus den Rohspalten N, O, P, nicht aus Formelergebnissen; Anlagecode aus dem Objektnamen
- Räume und Zonen (FA-210, PR-16, Entscheid vom 22.12.2026, #232) werden pro Anlage und Kürzel über die beteiligten Blätter zusammengefasst. Die individuellen Gerätetexte aus Spalte R bleiben am jeweiligen Gerät erhalten. Eine eindeutig erkennbare Raumnummer wie «1-166» bei 2111/R10 ist ein Vorschlag. Nur die ausdrückliche Bestätigung für die einzelne Gruppe übernimmt ihn. Ohne Bestätigung oder bei widersprüchlichen bzw. leeren Angaben bleibt die Nummer offen. Es gibt keine automatische Namensvergabe und keinen Ersatz durch Anlagenraum oder Montageort. Der Folgeimport schützt bestätigte Werte und ändert keine bestehenden Gerätenummern. Frühere ungeprüfte Übernahmen lassen sich in der Raumverwaltung nachprüfen.
- FA-210, PR-02, PR-06 (#242) unterscheiden das Kürzel R01–R99 bzw. Z01–Z99 von der physischen Nummer. RNN und ZNN sind Katalogmuster. B4-Anträge führen sie wie gültige Raum- und Zonenkürzel auf R01 bzw. Z01 zurück (FA-406, FA-407, FA-411). R00/Z00 und unaufgelöste Muster sperren die Übernahme als konkreter Anlageteil. In der Vorschau stehen der Gerätetext aus R und der Montageort aus BB separat. Der Montageort kann abweichen und liefert keinen Nummernvorschlag. Eine Raumkorrektur ändert weder R noch BB oder den Object Name.
- FA-210, PR-16 (#241) gelten für jede Gerätenummer einzeln. Hat der frühere B5-Import nachweislich den ungeprüften Raumtext auf unveränderte Geräte verteilt, bleibt dieser als ungeprüfter Altwert erhalten. Die Nummer gilt bis zur individuellen Bestätigung oder ausdrücklichen Auswahl in der Sammelkorrektur als offen, auch bei gleicher Zeichenfolge. Eine reine Raumkorrektur, Bearbeitung anderer Felder oder Duplikation bestätigt sie nicht. Nachträglich bearbeitete und manuell erfasste Werte bleiben geschützt.
- Zuordnung zur Katalogvorlage über Apparat, Variante und Objektadressen. Fehlen einem Gerät Objekte oder kommen welche hinzu, legt der Import pro unterschiedlicher Objektmenge eine Projektvorlage an (Variante 2, 3 …) und ordnet die Geräte ihr zu. Abweichende Werte einzelner Objekte bleiben Abweichungen am Gerät (FA-409, FA-410).
- Ein Apparat ohne Katalogvorlage wird zur Projektvorlage ohne Basis; der Import stellt den B4-Antrag dafür und meldet ihn im Prüfbericht (FA-411).
- Der Import gilt für ein gewähltes Projekt und bindet sich an dessen Katalogversion (gebunden, sonst die neueste veröffentlichte). Fehlende Gebäudegruppe, IWS-Code, Schaltschrank, Anlagen, Controller, MS/TP-Geräte und Räume legt er aus der Datei an; ein neuer Schaltschrank kommt ins gewählte Projekt, neue Nummern sind provisorisch. Gebäudegruppe und IWS-Code anlegen oder verknüpfen darf nur, wer Stammdaten bearbeiten darf; einen Schaltschrank anlegen, wer ihn auch von Hand im Projekt anlegen darf; einen vorhandenen Schaltschrank ohne offenes Projekt aufnehmen nur, wer Projekte verwaltet. Sonst steht das als Fehler im Prüfbericht (geklärt am 9.12.2026)
- Importieren darf, wer im Projekt Feldgeräte anlegen darf: Bauherr/MTE und Planer mit Bearbeitungsrecht in Phase 3; Unternehmer legen keine Feldgeräte an. Ein Controller, der nicht mehr im Entwurf ist, nimmt keine neuen Geräte, MS/TP-Geräte oder Anlagen aus dem Import auf; das steht als Fehler im Prüfbericht (geklärt am 9.12.2026)
- Bei abweichenden Objektnamen zeigt die Vorschau den Namen aus der Datei und den aus der Gerätezuordnung gebildeten Zielnamen. Neue Geräte mit solchen Abweichungen werden nur übernommen, wenn alle zugehörigen Zielnamen ausdrücklich bestätigt wurden. Der Dialog lässt die Wahl zwischen dem Auslassen der betroffenen Geräte und der Bestätigung ihrer Zielnamen. Die Grundwahl und bestätigte Raumvorschläge verändern diese Entscheidung nicht (#236). Bei Zielkollisionen (PR-01) bleibt das betroffene Gerät ausgelassen. Der fachliche Entscheid zum widersprüchlichen Raumcode im Referenzprojekt bleibt bei MTE offen (#122).
- Die Übernahme läuft in einer Transaktion: scheitert Struktur oder Projektvorlage, bleibt nichts übernommen. Feldgeräte mit Fehlern aus der Datei (z. B. doppelter Objektname) legt der Import nicht an und meldet sie unter «Nicht übernommen». Die Live-Aktualisierung kommt als ein Ereignis pro Import
- Bestehende Daten werden abgeglichen: Der Prüfbericht zeigt pro Controller, Feldgerät und Objekt, was neu, gleich, abweichend oder nur in InfraLink vorhanden ist. Bei Abweichungen wählt man pro Feld oder gesammelt, ob die Datei oder InfraLink gilt. Nur in InfraLink Vorhandenes bleibt und wird gemeldet. Gesperrte Feldgeräte (FA-706) und Datensätze, die sich seit der Vorschau geändert haben, werden nicht übernommen, sondern gemeldet (geklärt am 9.12.2026). Grundwahl ist InfraLink. Die Description ist nicht wählbar, sie folgt aus den Texten. Ein Objekt, das nur die Datei hat, kommt mit der Wahl «Datei» als Option der Vorlage oder als eigenes Objekt dazu (FA-507). Für den Abgleich gelten dieselben Rechte und Prüfregeln wie beim Speichern von Hand
- Die Bezeichnung von Anlageteil und Apparat (Spalten J, K) übernimmt der Import aus der Datei, wenn sie von B3 abweicht, z. B. «Druckwaechter» statt «Druckfuehler». Sie gilt für das Feldgerät in Description und Export, auch nach späterem Speichern; ohne eigene Bezeichnung gilt B3. Die Grösse auf Objektzeilen (BA) wird zur Grösse des Objekts (geklärt am 9.12.2026)
- Auf Objektzeilen bleiben abweichende Bezeichnungen in J und K und der für die Description verwendete Text in Q separat erhalten. Ein leeres R, das auch in der Description fehlt, unterdrückt den Gerätetext (FA-505). Die Description entsteht aus den wirksamen Texten, T zählt die Zeichen des Ergebnisses. Der Rückvergleich weist Rand-Leerzeichen gesondert aus (#123).
- Zustandstexte behalten die Reihenfolge und die Positionen der Zustände. Beim Import leere D- und AO-Zellen bleiben bei fehlendem Zustandstext leer. Der Export verwendet die ursprüngliche Nummer aus AO nur, wenn sie in der ausgegebenen B2-Version genau zum Zustandstext passt. Abweichungen der Referenznummer bleiben im Rückvergleich sichtbar (PR-14, T-03, #125).
- Unbekannte B4-Kombinationen prüft der Import gegen die Katalogversion des Projekts (gebunden, sonst die neueste veröffentlichte; geklärt am 8.12.2026)
- Ungültige B4-Kombinationen, leere Anlagecodes und `#N/A` erscheinen im Prüfbericht und werden markiert übernommen

Abnahmekriterium: Import und anschliessender B5-Export von 228 1111 00 ergeben inhaltlich dieselben Werte in allen Spalten B–BG (abgesehen von normierten IP-Adressen, korrigierten Optional-Kopfzeilen und dem Format von Datumswerten).

### 6.3 Import von Katalogen

Bauherr/MTE lädt eine B5-Mastervorlage hoch. InfraLink liest «Definition AT Funktionen», B2, B3, B4 und «Abgleich\_Hierarchie B4», zeigt die Unterschiede zur aktuellen Version (neue, geänderte, entfernte Vorlagen und Kombinationen) und veröffentlicht sie als neue Katalogversion. Entfernte B4-Einträge werden auslaufend, nicht gelöscht.

Regeln beim Lesen (Entscheid 8.12.2026):

- Die Kategorie einer Vorlage ist der Apparat aus B4 (z. B. «Pumpe» für AaaPueNN); danach filtert die Vorlagen-Bibliothek (FA-555).
- Die Einheit analoger Objekte (AI, AO, AV) wird aus der Bemerkungsspalte übernommen, wenn die Zelle nur eine Einheit enthält (°C, %, lux, m3/h …). Alles andere bleibt Bemerkung (FA-408).
- Der Import erzeugt zuerst einen Entwurf mit Prüfbericht; veröffentlicht wird er in einem zweiten, bewussten Schritt (FA-403). Unveränderte Vorlagen behalten ihre Versionsnummer, geänderte zählen um eins hoch.
- B4-Kombinationen aus freigegebenen Anträgen bleiben aktiv, auch wenn sie in der Datei fehlen; der Prüfbericht führt sie separat auf.
- Veröffentlicht wird nur ein Entwurf, der auf der neuesten veröffentlichten Version beruht. Eine B4-Freigabe übernimmt die Kombination in offene Entwürfe und hebt sie auf die neue Version an.
- «Veraltet» und «Ersatz nötig» vergleichen immer mit der neuesten veröffentlichten Version, auch in Projekten mit gebundener Version. Fehlt die Vorlage eines Geräts in der neuesten Version, steht es in «Ersatz nötig».

### 6.4 Export B5-Excel

Für importierte Schränke gibt es zusätzlich eine ausdrücklich gekennzeichnete **B5-Referenzausgabe** (T-03, ADR 0008). Sie bewahrt bei unveränderten Daten die ursprünglichen Beschriftungen, Anlageblöcke, Stempel, Rand-Leerzeichen, Typmarkierungen und Summen sowie B4-Prüfergebnisse und B2-Verweise der Excel-Quelle. Das gilt auch bei widersprüchlichen Formelergebnissen. Quellnamen mit Mehrdeutigkeiten und Zeilen ohne Namen bleiben als Herkunft mit Blatt und Zeilennummer nachvollziehbar. Sie lösen keine automatische fachliche Umbenennung aus. Das zusätzliche Blatt «Quellzeilen» sichert für diese Fälle die Werte B–BG mit Excel-Zeilennummer und GA-Gerät, einschliesslich beider Vorkommen einer Dublette. Der Abgleich prüft die Herkunft jeder betroffenen Zeile und die zugeordnete Arbeitszeile getrennt. Der direkte Vergleich der Controllerblätter bleibt als Rohbefund sichtbar. Die Ausgabe enthält keine Makros. Arbeitsstand, Prüfung, regulärer Export, CSV und Revisionen verwenden weiterhin die Fachregeln. Geänderte Daten haben Vorrang vor historischen Werten.

Eine Datei pro Schaltschrank, ein Blatt pro SPS-Controller (bzw. MS/TP-Gerät), dazu die verwendeten Beilagen B2, B3, B4 und die Vorlagen der gebundenen Katalogversion. XLSX ohne Makros genügt. Alle Rollen bearbeiten in InfraLink. Dort entstehen die Änderungsstempel gemäss FA-106. Lokale Änderungen an der exportierten Datei fliessen nicht in den Änderungsnachweis ein (#86, #144). Dateiname nach Nummerierungskatalog aus der Schaltschrank-Nr. (bei Medienschränken mit Zusatz, z. B. E_228_6500.01_42_…), Dokumentart 42: `E_228_1111_42_GA-Objektliste_2026_12_07.xlsx`.

| Spalten | Inhalt |
| --- | --- |
| B, C | BACnet Object Name, Description |
| D, E | Zustandstext (Kurzform aus B2), Meldeklasse («-» wenn leer) |
| F, G | BMK, GMS sichtbar («Nein» nur wenn ausgeblendet, sonst leer) |
| H, I | Zuständigkeit P/U, Doublettenkontrolle (1) |
| J–P | Anlageteil, Apparat (Text und Kürzel), Position; L Anlageteil + Apparat als Kürzel, M Prüfung gegen B4 (PR-06) |
| Q, R, S, T | Text Anlageteil + Apparat, Text-Individuell, Text-Fix, Anzahl Zeichen |
| U, V | leer (Aggregat, Pos. werden nicht geführt) |
| W–AK | Objekttyp als 1, sonst «-» |
| AL, AM, AN, AO | Adresse, Ref.Obj., Alarm/Definition, Zustandstext-Referenz («-» wenn leer) |
| AP–AS | HW-Punkte DO, AO, DI, AI («-» wenn 0) |
| AT | Bemerkung |
| AU, AV | Letzte Änderung, Kürzel der ändernden Person (FA-106); beim B5-Import übernommen, bis das Objekt in InfraLink geändert wird |
| AW–BG | Feldgeräte-Spezifikation auf der Feldgerätezeile; auf der Objektzeile in BA die Grösse des Objekts |

Zeile 14 enthält die Zähler pro Objekttyp und HW-Punkt. IP-Adressen werden ohne führende Nullen ausgegeben. Export ist für den aktuellen Stand und für jede Revision möglich.

### 6.5 Export CSV und JSON

- CSV: flache Objektliste pro Controller, Semikolon, UTF-8, Spalten wie B5
- JSON: vollständige Struktur Gebäudegruppe bis BACnet-Objekt inklusive Spezifikation, Katalogversion und Schemaversion des Exports

### 6.6 Export EDE

Nach KBOB-Empfehlung BACnet Anwendung 2021 (Kapitel 3.9): EDE der BACnet Interest Group Europe, mindestens Version 2.3, vier Tabellen, UTF-8, Einheiten als BACnet Engineering Units. Für die gekennzeichnete EDE-Prüfausgabe schreibt InfraLink vier CSV-Dateien pro Controller mit Semikolon als Trennzeichen. Die verbindlichen Pflichtspalten und die Aufteilung für den Produktivimport bestätigt der GMS-Integrator noch (OP-02). Die Prüfausgabe ersetzt die Zielabnahme T-12 nicht.

| Datei | Inhalt aus InfraLink |
| --- | --- |
| EDE | Keyname, Device Instance, Object Name, Objekttyp, Instanznummer, Description, Hi/Low-Limit aus Alarm/Definition, Zustandstext-Referenz, Einheit |
| StateTexts | Zustandstexte aus B2 mit Referenznummer |
| UnitTexts | verwendete Einheiten |
| ObjectTypes | verwendete BACnet-Objekttypen |

EDE verlangt eine Instanznummer, die pro Controller und Typ eindeutig ist. Die Adresse (AI01) reicht dazu nicht, weil sie sich in jedem Feldgerät wiederholt. InfraLink schlägt deshalb beim Anlegen die nächste freie Instanznummer pro Typ und Controller fortlaufend vor (höchste vorhandene + 1). Die Nummer ist von Hand änderbar; PR-12 verhindert Doubletten. Danach ändert InfraLink sie nicht mehr von selbst, auch nicht beim Umbenennen oder Verschieben, damit das GMS die Objekte wiedererkennt.

**Bestand mit programmierten Instanzen (FA-823).** Ein berechtigter Projektbearbeiter wählt einen SPS- oder Engineering-Auszug, benennt den Quellstand und bestätigt, dass er die programmierten Nummern belegt. Die Vorschau ändert keine Daten. Der Abgleich betrifft die aktuelle SPS einschliesslich ihrer MS/TP-Geräte. B5 bleibt für Namen, Typen, Gerätedaten und die Objektliste führend. Die Übernahme kann nur Objektinstanzen und deren Herkunft bestätigen. Ein Exportvorschlag ist kein Nachweis.

Für die Sammelübernahme müssen Device Instance, Typ und vollständiger Object Name exakt übereinstimmen. Gross- und Kleinschreibung, Leerzeichen und Präfix zählen. Die Nummer muss pro Typ frei oder schon demselben Objekt zugeordnet sein. Änderungen bestehender Zuordnungen oder ein abweichender Name brauchen eine einzelne ausdrückliche Bestätigung mit dem vollständigen Zielnamen und Begründung. Namensteil oder Adresse allein genügen nie. Mehrfach vorkommende Namen oder Paare aus Typ und Nummer, Fremdgeräte, Typkonflikte, anderweitig belegte Nummern und fehlende Positionen bleiben offen. Ein korrigierter Auszug oder Arbeitsstand erfordert eine neue Vorschau.

Für die Vorschau genügt die Berechtigung zur Bearbeitung von Struktur oder Ausführungsdaten. Die Instanznummer gehört zu den Ausführungsdaten. Nur wer diese bearbeiten darf, darf Zuordnungen übernehmen. Planer können im Entwurf vergleichen und die Lieferung vorbereiten. Gesperrte SPS-Stände und Fremdsperren bleiben geschützt. Doppelte JSON-Schlüssel sind ungültig. Widersprüche zwischen dem Mandantenschema im Namen und angegebenem Objekttyp oder Controller bleiben offen. Eine Änderung am Feldgerät entwertet die Vorschau auch bei unverändertem Object Name. Jeder übernommene Stand hält Quellart, Quellstand, Dateiprüfsumme, Bearbeiter, Zeitpunkt, bisherige und bestätigte Nummer, Quellname und Ziel fest. Eine spätere Umbenennung erfordert eine neue Bestätigung des Bezugs. Das Protokoll bleibt erhalten. Die Rohdatei wird nur zur Verarbeitung verwendet.

**Lieferung zur Prüfung (FA-824).** Der Vorschlag «EDE 2.3 · InfraLink 1» verwendet je Controller die Tabellen `_EDE.csv`, `_StateTexts.csv`, `_Units.csv` und `_ObjTypes.csv`. Umfang, Kopfzeilen, Pflichtfelder, Kodierung und ein synthetischer Prüffall stehen in [GMS-Abnahme](gms-abnahme.md). Eine spätere Vereinbarung mit dem Integrator erhält eine eigene Formatversion. OP-02 bleibt offen.

Berechtigte Bearbeiter der aktuellen Phase und die Bauherrschaft bereiten den gespeicherten Stand zur Übergabe vor. Dafür muss jede Instanz mit dem bestätigten SPS- oder Engineering-Auszug belegt sein. Eine lokale Prüfausgabe mit Vorschlägen bleibt separat möglich. Bei vorhandenen SPS-Revisionen weist InfraLink den Bezug zur jüngsten Revision aus. Das Paket bildet den gespeicherten Stand der Vorbereitung ab und besitzt eine eigene Nummer. Spätere Änderungen berühren dieses Paket nicht.

Nur die Bauherrschaft kann eine bestimmte, zuvor einsehbare Lieferung zur Übergabe freigeben. Den Prüfstand mit allen vier Dateien, ZIP-Archiv, Prüfsummen, Formatversion, Zuordnungen, Quellenbezug, beteiligten Personen, Zeitpunkt und Revisionsbezug unveränderlich aufbewahren. Eine Freigabe erzeugt keine BACnet-Objekte, ändert keine B5-Werte und bestätigt weder OP-02 noch den Import im Ziel-GMS.

**Rückvergleich des GMS (FA-825).** Bauherr/MTE wählt eine freigegebene Lieferung und lädt den unabhängigen Ist-Auszug im internen T-12-Format. Gerät und Device Instance müssen übereinstimmen. Eine Instanz ist durch Typ und Nummer bestimmt. Fehlende oder zusätzliche Schlüssel, abweichender vollständiger Name, abweichende Einheit und geänderte Reihenfolge oder Schreibweise der Zustände werden pro Objekt angezeigt. Fehlende Pflichtfelder und doppelte Namen oder Instanzen machen den Auszug ungültig. Ein leeres Ziel ist als vollständiger Fehlbestand auszuweisen.

Nach der Vorschau hält MTE den Lauf mit einer Verweiskennung aus einer geschützten Ablage fest. Prüfsummen von Paket und GMS-Datei, Lieferstand, Bearbeiter, Zeitpunkt, Ergebnis und Zähler bleiben nachvollziehbar. Für einen externen Nachweis muss MTE ausdrücklich bestätigen, dass das Importprotokoll des Integrators vorliegt. Der Verweis enthält weder Zugangsangaben noch eine freigegebene Downloadadresse. Die Rohdatei und die Zeilen aus dem Zielsystem werden nach dem Vergleich verworfen. Ein erneuter Lauf ergänzt den Verlauf. Auch eine Übereinstimmung aller Felder ersetzt weder OP-02 noch die Prüfung der übrigen Importbedingungen nach T-12.

Die B5-Arbeitsmappe liefert keine Objektinstanzen. Für den lokalen Vergleich behält die Prüfausgabe vorhandene Nummern bei und schlägt für fehlende Nummern je Typ in aufsteigender Reihenfolge der Object Names nach derselben Regel freie Nummern vor. Diese Vorschläge gelten nur im jeweiligen Paket und werden weder in den Arbeitsstand geschrieben noch für den Produktivimport freigegeben. Die Anzahl steht am Paket. Bei ungültigen oder doppelten Instanzen, fehlender Device Instance, fehlender Zuordnung eines Zustandstexts zu B2 oder unbekannter expliziter Einheit schlägt die Prüfausgabe mit Hinweis fehl. Die Prüfausgabe verwendet den gespeicherten Arbeitsstand, einschliesslich der Objekte der MS/TP-Blätter. Sie übernimmt numerische High_Limit und Low_Limit aus AN. Freie Platzhalter bleiben leer. Dazu gehört «Einheit Individuell» in AN der Excel-Referenz. Eine ausdrücklich genannte unbekannte Einheit in AN oder AT ist kein Platzhalter. Bei Analogobjekten ohne Einheit in AT gilt eine eindeutig angegebene Einheit in AN.

## 7 Nicht-funktionale Anforderungen

Die Zielwerte sind von der MTE bestätigt. Lizenz- und Hostingmodell sind entschieden (Kapitel 9.2); konkrete Preise und Support-Stufen regelt der Vertrag.

### 7.1 Leistung und Mengen

| ID | Anforderung | Zielwert |
| --- | --- | --- |
| NFA-101 | Projektgrösse | über 100'000 BACnet-Objekte pro Projekt, rund 150 und mehr SPS-Controller |
| NFA-102 | Objektliste eines Controllers laden, filtern, suchen | unter 1 s bei 20'000 Objekten; Tabellen laden seitenweise bzw. virtualisiert |
| NFA-103 | Feldgerät aus Vorlage anlegen inklusive Prüfregeln | unter 2 s |
| NFA-104 | B5-Export eines Schaltschranks mit 2'000 Objekten | unter 30 s, als Hintergrundauftrag mit Fortschritt |
| NFA-105 | B5-Import eines Schaltschranks mit 2'000 Objekten | unter 60 s inklusive Prüfbericht |
| NFA-106 | Live-Update und Sperranzeige bei anderen Sitzungen | unter 1 s nach dem Speichern bzw. dem Fokus |

### 7.2 Sicherheit und Datenschutz

- Hosting und Datenhaltung in der Schweiz, inklusive Backups
- Verschlüsselung bei Übertragung (TLS) und im Ruhezustand
- Strikte Mandantentrennung auf Datenebene, serverseitig durchgesetzt
- Rechte- und Status­prüfung serverseitig bei jedem Zugriff, auch über Schnittstellen
- Anmeldung per Microsoft Entra ID (SSO) und E-Mail/Magic Link, nur für eingeladene Konten; Sitzungen laufen nach 7 Tagen Inaktivität ab
- Audit-Log unveränderlich und für Bauherr/MTE einsehbar; Planer und Unternehmer sehen die Historie nur mit Berechtigung am betreffenden Controller (Projekt- oder Schrankzugriff mit Schreibrecht), reine Leserechte nicht (FA-704, geklärt am 9.12.2026)
- Einhaltung von Schweizer DSG; personenbezogene Daten beschränken sich auf Benutzerkonten
- Backups täglich, Wiederherstellung getestet; Datenverlust höchstens 24 h, Wiederherstellung innert 8 h
- Für die Wiederanlaufprobe zählt die Zeit vom Ausfall des Dienstes bis zur bestätigten Benutzbarkeit einschliesslich Anmeldung, Berechtigungen, Revisionen und Exporten. Verlorene Änderungen seit dem gesicherten Stand sind einzeln abzugleichen. Lokale Probe und Betriebsnachweis bleiben getrennt (T-37).

### 7.3 Benutzerfreundlichkeit

- Desktop zuerst (ab 1280 px Breite); Tablet lesend nutzbar
- Sprache Deutsch (de-CH) im MVP; weitere Sprachen vorbereitet
- Inline-Bearbeitung in Listen ohne Dialoge, wie von der FZAG im Februar 2025 gewünscht
- Stufenweise Auswahl beim Anlegen (Progressive Disclosure): nur wählbar, was die vorherige Auswahl erlaubt
- Fehler am betroffenen Feld mit Klartext und Lösungshinweis
- Bedienbar per Tastatur in Tabellen; Barrierefreiheit nach WCAG 2.1 AA

### 7.4 Zusammenarbeit

- Sperre pro Feldgerät inklusive BACnet-Objekte, automatisch beim Fokus, Freigabe beim Verlassen oder nach 2 Minuten Inaktivität (FA-706)
- Live-Anzeige, wer an welchem Controller und Feldgerät arbeitet
- Änderungen anderer erscheinen ohne Neuladen, für alle Fachobjekte (FA-707); Konflikte mit eigenen Entwürfen werden markiert (FA-708)
- Der Server ist massgebend: er prüft Sperre, Rechte und Status bei jedem Speichern; die Live-Verbindung ist nur Anzeige
- Live-Ereignisse gehen nur an Benutzer, die das Objekt sehen dürfen (Mandant, Projekt, Rolle)

### 7.5 Betrieb

- Hosting bei Infomaniak auf einem VPS in der Schweiz: App und PostgreSQL als Container, tägliche Backups in einen getrennten Infomaniak-Speicher
- Ausbau bei Wachstum: Datenbank auf eigenen VPS, mehrere App-Instanzen hinter einem Load Balancer; die Live-Updates funktionieren auch über mehrere Instanzen
- Support-Stufen (z. B. Basis und Premium) mit Reaktionszeiten sind Teil des Abo-/Lizenzvertrags
- Verfügbarkeit während der Geschäftszeiten Mo–Fr 07:00–19:00 mindestens 99.5 % pro Monat
- Updates ohne Datenverlust. Wartungsfenster ausserhalb der Geschäftszeiten ankündigen.
- Vor dem ersten Schreibzugriff prüfen der Migrationsbefehl und der Bereitstellungsablauf das ausdrücklich erwartete Ziel und den Ausgangsstand. Für bestehende Datenbanken ist eine zum Bestand passende, geprüfte Sicherung erforderlich. Die Freigabe für einen leeren Testcontainer oder eine leere Erstinstallation gilt nie für einen bestehenden Datenbestand. Die Prüfung gilt auch für das Setzen von Rollenpasswörtern (#92, T-31, ADR 0020).
- Überwachung von Fehlern und Antwortzeiten
- Vollständiger Datenexport eines Mandanten jederzeit möglich (JSON), damit kein Anbieter-Lock-in entsteht

### 7.6 Wartbarkeit

- Fachliche Regeln (Namensschema, Kataloge, Nummernvorschläge, Pflichtfelder pro Phase) sind konfigurierbar statt fest programmiert
- Dokumentierte Programmierschnittstelle für alle Funktionen der Oberfläche
- Die Prüfansicht lädt Objektabweichungen und Revisionsunterschiede seitenweise mit höchstens 200 Einträgen. Die Gesamtzahlen bleiben sichtbar. Bei einer Sammelbestätigung sendet sie nur die angezeigten offenen Felder mit ihrer geprüften Objektversion. Hat sich der Stand geändert oder wurde ein Feld bereits bestätigt, wird die gesamte Auswahl zurückgewiesen. Eine vorhandene Bestätigung für denselben Wert bleibt erhalten (PR-18, FA-703, FA-704, #295).
- Datenbankänderungen versioniert und automatisiert
- Automatisierte Tests mit dem Referenzprojekt 228 1111 00 als Testdatensatz
- Frontend mit React und TypeScript, Toolchain Vite+ (vp: dev, check, test, build)
- Backend in TypeScript mit NestJS (saubere Objektorientierung), Datenbank PostgreSQL, Anmeldung mit Better Auth (Open Source, ohne Lizenz- oder Nutzerkosten); Begründung in `docs/adr/0001-backend-datenbank-auth-hosting.md`

## 8 Verifizierung und Abnahme

Referenz für alle Tests ist Schaltschrank 228 1111 00 «Klimazentrale Busgate Süd» (IWS B15) aus der fertigen Objektliste. Die FZAG unterzeichnet wie bisher pro Sprint ein Protokoll mit Revision und Freigabe.

### 8.1 Verifizierung

| Test | Ablauf | Erwartetes Ergebnis | Deckt |
| --- | --- | --- | --- |
| T-01 | Anlagedatenbank importieren | 228 1111 00 mit Raum-Nr. 1-125 und genau 21 Anlagen (1111, 1116, 1721–1729, 1731, 1741, 1811, 2111, 3611–3614, 4211, 5712); B15 ist Gebäudegruppe 228 zugeordnet | FA-201, FA-202 |
| T-02 | Fertige Objektliste B015 importieren | 3 Controller (AAA, BAA, CAA), 1'890 BACnet-Objekte; Prüfbericht nennt 34 Excel-Quellzeilen für 33 eindeutige Feldgeräte mit unbekannter B4-Kombination (23 Kombinationen pro Anlageart-Bereich, u. a. Anl + Sol in 4211) und separat 1 Feldgerät ohne Anlagecode. Gleiche Gerätenamen erzeugen kein zweites Feldgerät. Bei fehlendem Anlagecode und vollständig übereinstimmenden Objektnamen wird der Bestand beim Wiederimport nur lesend zugeordnet. «Optional»-Kopfzeilen zählen nicht als Feldgerät | Kapitel 6.2, PR-02, PR-06 |
| T-03 | Import, dann B5-Export | B5-Referenzausgabe gemäss 6.4. Spalten B–BG inhaltlich gleich wie Original, ausser IP-Format, Optional-Kopfzeilen und Datumsformat. Bei nicht eindeutigen Namen sind alle betroffenen Quellzeilen vollständig und die Zuordnungen zum Arbeitsstand getrennt nachzuweisen | Kapitel 6.4 |
| T-04 | Neues Ventil in Anlage 2111, Raum R03, Controller BAA anlegen | Vorschlag Position 32 (höchste vorhandene: R07Vtl31); Name `B015_228_2111_BAA_R03Vtl32_AO01` | FA-501, FA-502 |
| T-05 | In Anlage 4211 Anlageteil Anl + Apparat Sol wählen | Nicht wählbar; Antrag möglich; nach Freigabe wählbar, neue B4-Version vorhanden | FA-406, FA-407, PR-06 |
| T-06 | Zwei Feldgeräte mit gleichem Namen anlegen | Zweites Speichern blockiert mit Hinweis auf das erste | PR-01 |
| T-07 | Planer bearbeitet Controller in Phase 5 | Nur lesend; Unternehmer kann U-Objekte und Spezifikation bearbeiten | FA-104, Kapitel 2.4 |
| T-08 | Controller mit offenem `???` zur Abnahme einreichen | Einreichen blockiert, offene Platzhalter gelistet | PR-15 |
| T-09 | Vorlage AaaPueNN um ein Objekt erweitern und veröffentlichen | Projekt zeigt betroffene Geräte als veraltet mit Unterschied; nichts ändert sich ohne Übernahme | FA-405 |
| T-10 | Benutzer von Mandant A fragt Daten von Mandant B ab, auch per Schnittstelle | Kein Zugriff | FA-101, Kapitel 7.2 |
| T-11 | Synthetisches Projekt mit 100'000 Objekten | Zielwerte aus Kapitel 7.1 eingehalten | NFA-101 bis NFA-105 |
| T-12 | EDE-Export von Controller AAA beim GMS-Integrator einlesen | Import ohne Fehler | Kapitel 6.6 |
| T-13 | A klickt in ein Feld von Feldgerät R03Vtl14, B öffnet dasselbe Gerät | B sieht innert 1 s die Sperre und A; Speichern von B wird auch per API abgewiesen; nach 2 Minuten ohne Aktivität von A ist das Gerät frei | FA-706, NFA-106 |
| T-14 | A benennt Gebäudegruppe 228 um und ändert eine Description in Controller BAA | B sieht beide Änderungen ohne Neuladen; C ohne Projektzugriff erhält keine Ereignisse dieses Projekts; Ereignisse zu mandantenweiten Stammdaten, die C ohnehin lesen darf (Kataloge, IWS-Codes), erreichen C weiterhin (geklärt am 9.12.2026) | FA-707, Kapitel 7.4 |
| T-15 | B hat eine Description im Entwurf, A speichert dasselbe Feld | B sieht den Konflikt und wählt beim «Alle speichern» | FA-708 |
| T-16 | Projektvorlage AaaVerNN · Variante 2 ohne AV01 ableiten, ein Gerät damit anlegen | Gerät ohne AV01; anderes Projekt unverändert; beim Prüfen erscheint die Variante einmal als zu bestätigende Abweichung | FA-409 bis FA-412, PR-18 |
| T-17 | Prinzipschema mit Legende, gedrehten Beschriftungen, L-förmiger Fläche und Raum ohne Regler lokal auswerten | Geräte und Luftmengen anhand der Zeichnung nachvollziehbar, keine Legenden-Treffer, fehlende Schätzwerte offen. Nur anonymisierte Varianten in CI. |
| T-18 | Plan im Browser korrigieren und erneut öffnen, vorhandenes und neues Gerät bestätigen, Konflikte und Rechte gegen PostgreSQL prüfen | Bestehendes Gerät bleibt unverändert. Neuanlage erzeugt genau einmal die vorab geprüften Objekte. Auch das Lösen einer Zuordnung nach Rückfrage lässt alle Ausführungsdaten unverändert und wird protokolliert. Keine projekt- oder mandantenfremden Zugriffe. |
| T-19 | Markiertes PDF und Excel-Planungslisten erneut öffnen | Fundstellen, Luftmengen, Zonen und Geräte stimmen mit dem Planungsstand überein. Schätzwerte und tatsächliche I/O bleiben getrennt. |
| T-20 | [#259](https://github.com/besart951/infralink/issues/259) · Planreihen bilden und Revisionen mit kontrollierter Übernahme vergleichen | FA-809 bis FA-812 · Nur ausgewählte Korrekturen und Links nach Bestätigung übertragen. Bewusst zurückgestellte Fälle nachvollziehbar weiterführen. Beim Wechsel Berechtigung und beide Versionen erneut prüfen, Vorgänger mit damaligen Fachdaten archivieren. Kein Eingriff in Geräte oder SPS-Abnahmen. |
| T-21 | [#260](https://github.com/besart951/infralink/issues/260) · Archivierte Geräte und Mehrfachverknüpfungen im Projekt nachvollziehen | FA-813 bis FA-814 · Nur aktuelle Revisionen für Projektmengen zählen. Ein Gerät und seine Hardware zählen einmal, auch beim Entfall in einem anderen Schema. |
| T-22 | [#261](https://github.com/besart951/infralink/issues/261) · Beschriftungsprofile versionieren und anhand einer freigegebenen Quelle prüfen | FA-815 · Die offizielle Namensbildung des Bauherrn und die B5-Referenz schützen. Keine Regel aus einem vermuteten Beispielprofil ableiten. |
| T-23 | [#262](https://github.com/besart951/infralink/issues/262) · SPS-Module und einzelne Hardwarepunkte manuell belegen | FA-816 · Freie, belegte, fehlende und reservierte Anschlüsse samt Export. Keine automatischen Belegungsvorschläge in dieser Lieferung. |
| T-24 | [#263](https://github.com/besart951/infralink/issues/263) · Funktionsbibliothek und projektspezifische Funktionsbeschriebe erstellen | FA-817 · Word und PDF aus demselben gespeicherten Stand ausgeben und wieder öffnen. Keine erfundenen Sollwerte, Strategien oder Alarme. |
| T-25 | [#264](https://github.com/besart951/infralink/issues/264) · Herstellerneutrales Übergabepaket je SPS und Revision ausgeben | FA-818 · Beide Formate unabhängig einlesen und mit den gespeicherten Fachwerten vergleichen. Keine direkte SPS-Kommunikation oder Zusage eines Herstellerimports. |
| T-26 | [#265](https://github.com/besart951/infralink/issues/265) · Freigegebene Artikel mit Zubehör und revisionsbezogenem Materialauszug verbinden | FA-819 · Materialliste ausgeben, eingefrorene Stände und Mehr- und Mindermengen vergleichen. Keine Bestellungen oder Lagerführung. |
| T-27 | [#266](https://github.com/besart951/infralink/issues/266) · Firmeninterne Preislisten, Projektkalkulation und Offerten schützen | FA-820 · Firmengrenzen serverseitig über API, Live-Daten, Protokoll und Exporte schützen. Bauherr erhält ausschliesslich explizit freigegebene Offertendaten. Keine ERP-Verbindung. |
| T-28 | [#267](https://github.com/besart951/infralink/issues/267) · Mobile Inbetriebnahmeprotokolle aus geprüften Projektdaten erzeugen | FA-821 · PDF und Excel je Prüfstand ausgeben und wieder öffnen. Keine automatische Prüfung oder direkte Anlagenkommunikation. |
| T-29 | [#268](https://github.com/besart951/infralink/issues/268) · Mängel und Restarbeiten in die technische SPS-Abnahme einbeziehen | FA-822 · Serverseitig in den bisherigen Statusübergang integrieren. Frühere Fachregeln und alleinige Berechtigung des Bauherrn erhalten, Restarbeiten nach Abnahme nachverfolgen. |
| T-30 | [#269](https://github.com/besart951/infralink/issues/269) · Gesamtablauf von der Planrevision bis zur Abnahme prüfen | T-20 bis T-30 · Regression der B5-Excel-Referenz, isolierte Sicherung und Wiederherstellung, CI und lokaler Stand dokumentieren. Keine Produktivumstellung. |
| T-31 | [#92](https://github.com/besart951/infralink/issues/92) · Migration und Bereitstellung | Falsches Ziel, falscher Ausgangsstand, lückenhaftes Journal oder fehlende bzw. unpassende Sicherung stoppen vor dem ersten Schreibzugriff. Erstinstallation nur bei leerer Datenbank. Geprüftes Update erhält die Daten und den Anwendungszugriff. | 7.2, 7.5 |
| T-32 | [#88](https://github.com/besart951/infralink/issues/88) · Bestandsinstanzen auf AAA nach Vorschau abgleichen | FA-823 · Ein zusätzliches Objekt ändert keine bestätigte Zuordnung. R03Tem01_AI01 und R04Tem01_AI01 werden nur mit vollständigem Namen, explizitem Ziel und Begründung zusammengeführt. Geänderte Quelldatei oder Arbeitsdaten, fremde SPS, Typkonflikte, Dubletten, falsche Rolle und fremde Sperren gegen PostgreSQL prüfen. |
| T-33 | [#142](https://github.com/besart951/infralink/issues/142) · Eigene EDE-Lieferung für eine SPS vorbereiten und freigeben | FA-824 · Unbelegte Nummern und fremde Zugriffe sperren. Formatversion, vier Tabellen, Prüfsummen und Instanzzuordnungen erneut öffnen. Freigabe nur durch MTE. Nach Änderungen am Arbeitsstand bleiben Inhalt, Revisionsbezug und Download bytegleich. |
| T-34 | [#143](https://github.com/besart951/infralink/issues/143) · GMS-Rückvergleich am freigegebenen Prüfstand | FA-825 · Gleich viele Objekte mit vertauschten Zuständen sind ein Fehler. Fehlende und zusätzliche Schlüssel, falsche Namen, Einheit, SPS, Dubletten, Rollen, alte Vorschau und Nachtest prüfen. Lokale Übereinstimmung erfüllt T-12 nicht. |
| T-35 | [#145](https://github.com/besart951/infralink/issues/145) · Pilotprotokoll und Konflikt bei 228 2111 | FA-826 · Testrollen und echte Zuständigkeiten trennen. Zwei Stände und die Kontrollkopie belegen. Fremden Schrank 228 4611 00 als Konflikt melden, Zuordnung unverändert lassen. Klärung, Abbruch, Rückfall, Wiederaufnahme, Rechte, Paralleländerungen und Projektgrenzen prüfen. |
| T-36 | [#147](https://github.com/besart951/infralink/issues/147) · Abnahmereife bei offenen Belegen | FA-827 · 70,1 Sekunden beim B5-Import scheitern. Fehlversuch und Nachtest nebeneinander prüfen. Ein lokaler Lauf, ein fehlender Betriebsnachweis oder ein abweichendes GMS sperren eine positive Bewertung auch per API. Die drei Fachentscheide und ein späterer Rückschritt bleiben erkennbar. |
| T-37 | [#93](https://github.com/besart951/infralink/issues/93) · Gesamtausfall auf isolierter Pilotkopie | Auf leerem Ersatzcluster aus verschlüsselter Sicherung wiederherstellen. Web, API, frische Anmeldung, Schreib- und Leserechte, Revision und unveränderter Export sind nachgewiesen. Fehlende Änderungen, Sicherungszeit, Ausfall und vollständige Wiederaufnahme sind erfasst. Datenverlust höchstens 24 h, Gesamtdauer höchstens 8 h. | Kapitel 7.2 und 7.5, FA-103, FA-104, FA-703 |
| T-38 | [#98](https://github.com/besart951/infralink/issues/98) · Lokale Pilotprobe mit Excel-Kontrolle | T-01 bis T-03 für AAA, BAA und CAA am unveränderten Kontrollstand prüfen. Auf getrennter Arbeitskopie AAA durch Planung, Ausführung und Abnahme führen. Nummernvorschlag und Dublette auf BAA, B4-Antrag in 4211 und neue Pumpenvorlage auf AAA prüfen. T-16 für Variante 2 im getrennten Testprojekt wiederholen. Lokale Ergebnisse, Zuständigkeiten und fehlende externe Belege unterscheiden. | FA-826, FA-827, 8.2 |

### 8.2 Validierung

Ein Pilotprojekt der FZAG läuft vollständig in InfraLink, parallel zur bisherigen Excel-Datei als Kontrolle. Validiert ist InfraLink, wenn Planer und Unternehmer die Objektliste ohne Excel erstellen, MTE sie prüft und freigibt und der GMS-Integrator den Export ohne Nacharbeit verwendet.

**Pilotprotokoll (FA-826).** Die Bauherrschaft führt mit dem bestehenden Projektverwaltungsrecht je Projekt getrennte Protokolle für lokale Testläufe und echte Piloten. Ein Testlauf lässt sich nicht in einen echten Pilot umwandeln. Die Eröffnung belegt den zugeordneten Schaltschrank mit seinen SPS, den Umfang einschliesslich Ausnahmen, Zeitraum, Umgebung, Software und Katalog, die beiden unabhängigen Quellstände «Anlagen aktiv» und B5, die Kontrollkopie, den gültigen Arbeitsstand und einen geprüften Wiederherstellungspunkt. Für Anlagen, B5 und die Kontrollkopie sind getrennte Nachweiskennungen zu verwenden. Eine bytegleiche Kontrollkopie ist zulässig. Die Vereinbarung zu den Meldewegen und zur Bestätigung von Korrekturen je Stammdatenbereich ist über eine geschützte Kennung zu belegen. Die für den Auftrag zuständigen Stellen werden je Rolle mit einer Kennung aus geschützter Ablage belegt. Nur im Testlauf sind Testrollen zulässig. Die Originale, Personendossiers und Zugangsdaten gehören nicht in das Protokoll.

Bei einer abweichenden Schrankzuordnung erfasst MTE den Konflikt einschliesslich Meldeweg und Zuständigkeit. Die Anlagedatenbank bleibt für die importierten Stammdaten führend. Die Klärung wird mit Ergebnis und geschütztem Beleg festgehalten. Eine Wiederaufnahme nach Stopp oder Rückfall erfordert die unveränderte Zuordnung von Schrank und SPS, die Auflösung offener Konflikte, einen bestätigten Stand und einen belegten Nachtest. Das Protokoll erhält alle Entscheide mit Zeitpunkt und Bearbeiter. Es ändert weder die Zuordnung noch die Betriebsumgebung. Massgebend bleibt der Ablauf im [Pilotprotokoll](pilotprotokoll.md).

**Abnahmereife (FA-827).** Zu jeder im [Pilotprotokoll](pilotprotokoll.md) geführten Voraussetzung gehören Stand, zuständige Rolle, Ergebnis und Verweis in der geschützten Ablage. Die vier Zustände sind «offen», «lokal geprüft», «extern bestätigt» und «nicht bestanden». Ohne Eintrag ist die Voraussetzung offen. Das Ergebnis jedes weiteren Laufs verweist auf den vorigen Stand. Ein später bestandener Nachtest verdeckt einen früheren Fehlschlag nicht. Für T-11 gelten die unveränderten Grenzen aus 7.1, für die Wiederherstellung die Zeit bis zur vollständig nutzbaren Anwendung aus 7.2.

Für Formatvorgabe des Integrators, GMS-Import, fachliche Pilotabnahme und Betriebsnachweise ist die externe Bestätigung erforderlich. T-12 bezieht sich auf das protokollierte Ergebnis der freigegebenen Lieferung von AAA. Eine lokale Probe, ein unterbrochener Lauf, ein fehlender, veralteter oder negativer Pflichtnachweis schliessen eine positive Gesamtbewertung aus. Ein neuer Befund erfordert eine erneute Bewertung. Der Entscheid dokumentiert die drei Bereiche B5, Stammdaten und Makros einzeln. Je Bereich werden der Entscheid («offen», «zugestimmt» oder «abgelehnt»), sein Umfang, die verbleibende Excel-Nutzung, offene Arbeiten, Priorität und Zuständigkeit festgehalten. Nur drei Zustimmungen erlauben bei vollständig belegten Voraussetzungen eine positive Bewertung. Die Gesamtbewertung enthält auch die Begründung und den Rückfallweg. Er löst keine Produktivumstellung aus.

## 9 Anhänge

### 9.1 Glossar

| Begriff | Bedeutung |
| --- | --- |
| Anlage | Technische Anlage mit 7-stelliger Nummer, z. B. 228 1111 Klimaanlage Busgate Süd |
| Anlageart | Stellen 4–5 der Anlagenummer (z. B. 11 Lüftung, 21 Raumautomation, 36 Heizgruppe); bestimmt den Bereich in B4 |
| Anlageteil | Dreistelliges Kürzel aus B4, z. B. Zul (Zuluft), R01 (erstes Raumkürzel pro Anlage) |
| Apparat | Dreistelliges Kürzel aus B4, z. B. Vtl (Ventil), Ven (Ventilator) |
| B2, B3, B4 | Beilagen der GA-Masterobjektliste: Zustandstexte, Meldeklassen, Bezeichnungen |
| BMK | Betriebsmittelkennzeichen aus dem Elektroschema, z. B. 1020Y2 |
| B-PAT | Kopfdaten eines Controllers: Device Instance, Description, Location, IP, Subnetz, Gateway, VLAN |
| Definition AT Funktionen | Vorlagenkatalog: welche BACnet-Objekte ein Feldgerätetyp hat |
| EDE | Engineering Data Exchange, BACnet-Austauschformat für Objektlisten |
| GA-Gerät | Dreibuchstabiger Code: Controller, MS/TP-Gerät, Geräteart (AAA, BAA …) |
| Gebäudegruppe | Dreistellige Nummer nach Nummerierungskatalog, z. B. 228 = B15 Busgate Süd |
| IWS-Code | Gebäudekennung nach IWS-Konzept, z. B. B15, im Objektnamen B015 |
| MTE | Fachbereich der FZAG, Herausgeber der Richtlinien |
| NC | Notification Class, Meldeklasse nach B3 |
| P / U | Zuständigkeit Planer (SIA-Phase 3) bzw. Unternehmer (SIA-Phase 5) |
| Platzhalter | Wert `???` in einer Vorlage, der pro Feldgerät ausgefüllt werden muss |
| Text-Fix, Text-Individuell | Fester Text aus der Vorlage bzw. gerätespezifischer Zusatz (z. B. Raumnummer) |
| Projektvorlage | Projektspezifische Variante einer Vorlage aus «Definition AT Funktionen» oder neue Vorlage für einen Apparat ohne Katalogeintrag; wirkt nur im Projekt |

### 9.2 Offene Punkte

| Nr. | Punkt | Klären mit |
| --- | --- | --- |
| OP-02 | EDE: Datei pro Controller oder pro Projekt, Pflichtspalten des GMS. Version, Zeichensatz und Einheiten folgen der KBOB-Empfehlung BACnet (Kapitel 6.6) | GMS-Integrator |

Geklärt am 8.12.2026:

| Nr. | Punkt | Entscheid |
| --- | --- | --- |
| OP-01 | Vergabe der BACnet-Instanznummern | Fortlaufend pro Typ und Controller vorgeschlagen, von Hand änderbar (Kapitel 6.6) |
| OP-03 | B5-Export ohne Makros | XLSX genügt. Bearbeitung und Stempel ausschliesslich in InfraLink (Kapitel 6.4, Entscheid vom 20.12.2026) |
| OP-04 | Lizenz | Die FZAG zahlt als Mandant einen Abo-/Lizenzvertrag; eingeladene Planer und Unternehmer nutzen InfraLink in ihren Projekten ohne eigenen Vertrag. Weitere Bauherren werden eigene Mandanten mit eigenem Vertrag (Kapitel 2.5) |
| OP-05 | Hosting und Betrieb | Infomaniak VPS in der Schweiz, Container, tägliche Backups, Support-Stufen im Vertrag (Kapitel 7.5, ADR 0001) |

### 9.3 Referenzen

- [Beispiel fertige Objektliste 228 1111 00](https://drive.google.com/file/d/1mv9JKs6L92ZIHrA5ThPfppx0kcFqX84s/view?usp=drivesdk)
- [E\_228\_1111\_42\_GA-Objektliste\_2023\_08\_21](https://drive.google.com/file/d/1zS2cmNsadnA2ESoFFS6KOcNqlHO0REEN/view?usp=drivesdk)
- [Nummerierungskatalog Elektro 2023 v2.0](https://drive.google.com/file/d/1uinsR2ulkVggSpTIwOxZDbdl8RqFjdBL/view?usp=drivesdk)
- [Anlagedatenbank SK und Anlagen](https://drive.google.com/file/d/1vSRNswRx7RvjDlko9ONqA7wWBlMYmPfn/view?usp=drivesdk)
- [Elektroschema AUSFÜHRUNG 228 1111 00](https://drive.google.com/file/d/1_5FktA8gQDy60prziAU9nUz0bZegW4ru/view?usp=drivesdk)
- [Sektoren und Bereiche E 000 0009 25](https://drive.google.com/file/d/13_B6iXVHI1LkD-GvQhTf5bpczRmy4TTr/view?usp=drivesdk)
- [Exportvorlage](https://drive.google.com/file/d/1hjC6WI4bTst8dca6pBQLYinQUxruTq76/view?usp=drivesdk)
- [Anforderungsaufnahme](https://drive.google.com/file/d/1HYcxxaDq35ClNRT8s_oDTndtkduw_hch/view?usp=drivesdk)
- [Sprint 01](https://drive.google.com/file/d/1fcj2f3OnupMoUvP4_pCihcDx5ZUn5b82/view?usp=drivesdk), [Sprint 02](https://drive.google.com/file/d/1kzYnfHE7id07eVgQBGC0zptclqDX8CeB/view?usp=drivesdk)
- [Sitzungszusammenfassung 26.02.2025](https://drive.google.com/file/d/1PGk-JFOgDKBbWJog25iVPERuo_OkDVas/view?usp=drivesdk), [Transkript](https://drive.google.com/file/d/12zfli3R9J9COFzEYFTbiigXKgohGXdzH/view?usp=drivesdk)
- [Pflichtenheft-Vorlage](https://drive.google.com/file/d/1LVBoTe1koHze4E5EiQu6HL-fxKP1uh-n/view?usp=drivesdk)
- Beilage B5 GA-Masterobjektliste FZAG V2.2.3 (Mastervorlage, im Chat übergeben)
- [KBOB-Empfehlung BACnet Anwendung 2021 V2.0](https://www.kbob.admin.ch/dam/de/sd-web/znxVmQA1JG7b/20211130_KBOB-Empfehlung_BACnet_2021_V2.0_Publikation_DE.pdf)
- ADR 0001 Backend, Datenbank, Anmeldung, Hosting und Echtzeit (`docs/adr/0001-backend-datenbank-auth-hosting.md`)
- ADR 0002 Monorepo, Datenzugriff, API und Frontend-Bibliotheken (`docs/adr/0002-monorepo-datenzugriff-api-frontend.md`)
