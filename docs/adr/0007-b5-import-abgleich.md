# ADR 0007: B5-Import mit Struktur und Abgleich

- Status: angenommen
- Datum: 2026-12-09
- Bezug: Pflichtenheft 6.2, T-02, T-03, FA-409 bis FA-411, PR-06, PR-18, FA-706; ADR 0004, ADR 0005, ADR 0006

## Kontext

ADR 0005 legt fest, dass der B5-Import zustandslos in zwei Schritten läuft (Vorschau, Übernahme mit Prüfsumme). Am 9.12.2026 wurde geklärt: Der Import gilt für ein gewähltes Projekt, legt fehlende Struktur aus der Datei an, darf von allen ausgeführt werden, die im Projekt Feldgeräte anlegen dürfen, und gleicht bestehende Daten ab, wobei man pro Abweichung zwischen Datei und InfraLink wählt.

## Entscheid

**Plan als reine Fachlogik.** `packages/domain/src/b5-import.ts` ordnet jedes Feldgerät der passendsten Katalogvorlage zu (die wenigsten fehlenden und zusätzlichen Objekte). Weicht die Objektmenge ab, entsteht eine Variante als Projektvorlage; gleiche Objektmengen teilen sich eine Variante, vorhandene Projektvorlagen mit denselben Objekten werden wiederverwendet. Ein Apparat ohne Vorlage wird eine Projektvorlage ohne Basis mit B4-Antrag. Abweichende Werte einzelner Objekte werden Abweichungen am Gerät (`objectValues`). Der Text vor dem Text-Fix in der Description kommt aus der Datei, damit die Objekte dieselbe Description erhalten.

**Projekt bestimmt Rechte und Katalog.** Importieren darf, wer im Projekt Struktur und Feldgeräte anlegt (`canEditStructure`): Bauherr/MTE und Planer mit Bearbeitungsrecht in Phase 3, nur in offenen Projekten; Unternehmer nicht. Die Vorschau prüft dieselben Regeln wie die Eingabe von Hand und meldet Verstösse als Fehler, die die Übernahme sperren: Gebäudegruppe und IWS-Code anlegen oder verknüpfen nur mit Recht auf Stammdaten, einen vorhandenen Schaltschrank ohne offenes Projekt aufnehmen nur mit Recht auf Projekte, Medienanlage nur im Medienschrank, Device Instance gültig und frei (PR-09), Netzadressen lesbar (PR-10), neue Feldgeräte, MS/TP-Geräte und Anlagen nur an Controllern im Entwurf (Pflichtenheft 6.2). Katalog ist die gebundene Version des Projekts, sonst die neueste veröffentlichte.

**Struktur aus der Datei.** Fehlendes wird angelegt: Gebäudegruppe und IWS-Code aus dem Kopf, Schaltschrank aus der Schaltschrank-Nr. (provisorisch, im gewählten Projekt), Anlagen aus den Objektnamen mit der Bezeichnung des Anlageblocks (provisorisch), Controller aus dem GA-Gerät mit Kopfwerten, Räume und Zonen aus Anlageteil und Text-Individuell, Steuerung Controller → Anlage aus den Geräten. Vorhandenes wird nicht verändert, sondern abgeglichen.

**Neue Zuordnungen an bestehenden Controllern (FA-208, FA-209, FA-708).** Auch für ein einzelnes MS/TP-Blatt enthält die Vorschau die Version seiner SPS. Die Übernahme neuer Geräte und damit verbundener Anlagen kontrolliert diese Version unter derselben Sperre wie die manuelle Zuordnung. Bei fehlender oder veralteter Version scheitert der Strukturteil und die Transaktion wird zurückgerollt. Der reine Abgleich vorhandener Datensätze behält die Einzelbehandlung pro Savepoint.

**Abgleich pro Feld.** Die Vorschau nennt für Controller, Feldgeräte und Objekte: neu, gleich, abweichend, nur in InfraLink, gesperrt. Jede Abweichung hat einen stabilen Schlüssel (Objekt- oder Gerätename und Feld) und die Version des Datensatzes zur Zeit der Vorschau. Die Übernahme schickt die Datei, die Prüfsumme, eine Grundwahl (Datei oder InfraLink) und Einzelwahlen pro Schlüssel. Weicht die Version ab oder liegt eine Sperre bei jemand anderem (FA-706), wird der Datensatz nicht übernommen und im Ergebnis gemeldet.

**Zweiter Schritt umgesetzt.** Die Übernahme erhält neben der Datei das Feld `choices` (Grundwahl, Einzelwahlen pro Schlüssel, Versionen aus der Vorschau). Wählbar sind die Objektfelder von Text-Fix bis P/U und die Kopfdaten der Controller; die Description folgt aus den Texten. Ein Objekt nur in der Datei wird mit «Datei» eine eingeschaltete Option der Vorlage oder ein eigenes Objekt (FA-507); ein Objekt nur in InfraLink bleibt. Jedes Gerät und jeder Controller läuft in einem eigenen Savepoint über `FieldDeviceService.importMerge` bzw. `StructureService.updateControllerIn`, also mit denselben Prüfungen wie von Hand (Version, Sperre, Rechte pro Bereich, Prüfregeln); scheitert eines, bleibt es unverändert und steht unter «Nicht übernommen». Nicht wählbar sind Geräte, die die Datei nicht eindeutig beschreibt (Gerätename mehrfach, Objektname doppelt, Objekt eines anderen Geräts), und Geräte, die bei der Vorschau gesperrt waren; der Client sendet für sie keine Version, der Server lässt sie dann unverändert. Kennt B3 den Apparat einer Projektvorlage ohne Basis nicht, nimmt die Description deren Titel als Apparatnamen (`apparatusName`, `withTemplateApparatus`), damit ein späteres Speichern den Namen aus der Datei nicht durch den Code ersetzt; Katalogvorlagen und Varianten mit Basis bleiben bei B3.

**Ausbau in zwei Schritten.** Zuerst Vorschau und Übernahme für alles Neue (Struktur, Controller, Feldgeräte, Varianten, B4-Anträge); vorhandene Feldgeräte zeigt der Bericht mit ihren Abweichungen, übernimmt sie aber noch nicht. Danach die Wahl pro Abweichung für vorhandene Datensätze.

**Eine Transaktion, ein Ereignis.** Die Übernahme schreibt alles in einer Transaktion. Scheitert Struktur, Projektvorlage oder ein Gerät an Rechten, Sperre oder fehlendem Bestand, rollt sie ganz zurück; Fehler aus der Datei (z. B. doppelter Objektname) überspringen nur das Gerät und stehen unter «Nicht übernommen». Projektvorlagen entstehen nur für neue Geräte. Live geht ein Ereignis `b5_import` (`bulk-update`, Geltungsbereich Projekt und Schaltschrank, ADR 0004); Einzelereignisse unterdrückt `withCollapsedEvents`, ausser `project`, das die Sichtbarkeit verbundener Konten neu bestimmt. Das Audit-Log erhält jede Änderung wie bei Eingaben von Hand.

## Folgen

- Die fertige Liste 228 1111 00 ergibt 355 Feldgeräte und 1'890 Objekte; 1'887 Objekte entstehen mit identischer Description und identischen Werten, drei Abweichungen sind Fehler der Datei (Doublette, falsch zugeordnetes Objekt), die der Prüfbericht nennt.
- Viele Varianten (bei B015: 56) landen als Projektvorlagen im Projekt und werden beim Prüfen einmal bestätigt (PR-18).
- T-03 (geklärt am 9.12.2026): Ein Feldgerät speichert die Bezeichnung von Anlageteil und Apparat aus der Datei, wo sie von B3 abweicht (`field_device.system_part_text`, `apparatus_text`); sie gilt in Description und Export auch nach späterem Speichern. Jedes BACnet-Objekt hat eine eigene Grösse (`bacnet_object.size`, B5 Spalte BA). AU wird als Zürcher Wanduhrzeit gelesen, ein leeres AU/AV bleibt leer. Der Export schreibt leere Werte wie die Vorlage als «-», Spalte L (Anlageteil + Apparat) und M (B4-Prüfung). Mit der Referenzliste bleiben 134 von 2'243 Zeilen mit Unterschied: Kombinationen, die B4 der Katalogversion nicht kennt (M), mehrdeutige Zustandstexte in B2 (AO) und Fehler der Datei.

## Nachtrag zu T-03 und PR-01 (14.12.2026, #122)

Bei neuen Feldgeräten meldet die Vorschau Namensänderungen als Differenzen mit `field = objectName`. `file` und `infralink` enthalten Quelle und Ziel. Der Name bleibt berechnet und ist kein frei wählbares Feld (`selectable = false`). Eine Bestätigung setzt für jeden dieser Schlüssel explizit `choices.fields[key] = "infralink"`. Der Schlüssel bindet beide Namen. Eine Sammelwahl bestätigt keine Umbenennung. Ohne Bestätigung wird das Gerät unter «Nicht übernommen» gemeldet. Ein Zielkonflikt kann durch Bestätigung nicht aufgehoben werden. Vorhandene Geräte mit abweichenden Namen werden nicht automatisch umbenannt.

Diese technische Prüfung entscheidet nicht über den fachlich richtigen Raumcode. Die Zuordnung der widersprüchlichen Referenzzeile muss MTE vor der Abnahme klären.

## Nachtrag zu T-03 und FA-505 (14.12.2026, #123)

Die Gerätezeile liefert die gemeinsamen Bezeichnungen. Abweichende Objektzeilen behalten J, K und den Anfang der Description in `bacnet_object.designation` (Migration 0021). Weicht Q vom Text vor R und S ab, bleibt der ursprüngliche Zellwert separat erhalten, auch wenn er leer war. C wird aus den Bestandteilen gebildet, T aus der Länge von C. Ein bewusst leeres R bleibt ein leerer String, auch bei Teiländerungen. Der Fixtext stammt aus der Vorlage, sofern S nicht abweicht.

Die Migration ergänzt eine optionale Spalte. Bereits verlorene Bezeichnungen können aus der Datenbank allein nicht rekonstruiert werden. Der Abnahmenachweis bezieht sich auf einen frischen Import. Der Rückvergleich zählt auch Rand-Leerzeichen und die dadurch veränderten Zeichenlängen, bis die fachliche Bewertung vorliegt.
