# ADR 0005: Import und Export – Aufträge, Dateiformate, Revisionsstand

- Status: angenommen
- Datum: 2026-12-09
- Bezug: Pflichtenheft Kapitel 6, 7.5, FA-106, NFA-104, T-02, T-03; ADR 0001, ADR 0002, ADR 0004

## Kontext

M10 bringt den B5-Import bestehender Objektlisten und die Exporte B5-Excel, CSV und JSON. Offen waren:

- wie ein Export «als Hintergrundauftrag mit Fortschritt» läuft (NFA-104), auch mit mehreren App-Instanzen (Pflichtenheft 7.5);
- womit die Excel-Datei entsteht und wie sie reproduzierbar bleibt («derselbe Revisionsstand ergibt dieselbe Datei»);
- woraus der Export einer Revision entsteht, wenn Revisionen bisher nur die Objektfelder für den Vergleich halten;
- wie der B5-Import zwischen Prüfbericht und Übernahme Daten hält.

## Entscheid

**Exportaufträge in der Datenbank.** Tabelle `export_job` mit Mandant, Art (`b5-xlsx`, `controller-csv`, `tenant-json`), Parametern, Status (`queued`, `running`, `done`, `failed`), Fortschritt 0–100, Dateiname, Ergebnis als `bytea`, Fehler, Ersteller und Ablaufzeit (24 h). RLS wie alle Mandantentabellen.

- Jede API-Instanz hat einen Worker. Er holt Aufträge mit `FOR UPDATE SKIP LOCKED`, wird über `NOTIFY export_job` geweckt und fragt zusätzlich alle paar Sekunden ab. Damit läuft ein Auftrag genau einmal, auch mit mehreren Instanzen.
- Der Worker liest den Stand in einer Transaktion `REPEATABLE READ, READ ONLY` mit der Mandanten-ID für RLS. Der Fortschritt wird in eigenen kurzen Transaktionen geschrieben.
- Den Auftrag und seine Datei sieht nur, wer ihn angelegt hat. Beim Anlegen prüft der Server die Rechte wie beim Lesen des Schaltschranks bzw. Mandanten (Mandanten-Export: nur Mandanten-Admins).
- Abgelaufene Aufträge löscht der Worker. Ein Auftrag, der beim Neustart auf `running` steht, wird nach 10 Minuten ohne Fortschritt neu eingeplant.
- Der Client fragt den Fortschritt per REST ab; Live-Ereignisse für Aufträge gibt es nicht, weil nur der Ersteller sie sieht.

**Excel mit `write-excel-file`.** Die Bibliothek (MIT) ist schon für Tests im Projekt, schreibt mehrere Blätter, Spaltenbreiten und Formeln und ergibt für dieselben Daten byte-gleiche Dateien. Das MVP schreibt `.xlsx` ohne Makros (OP-03). Werte statt Formeln, auch in Zeile 14 (Zähler), damit die Datei ohne Neuberechnung stimmt. Datumswerte in AU als Datum mit Format `dd.mm.yyyy hh:mm`. Für `.xlsm` mit Makro-Paket (#86) müsste die Mastervorlage als ZIP gepatcht werden; das bleibt ausserhalb dieses Entscheids.

**B5-Layout als reine Fachlogik.** Spalten B–BG, Kopf, Anlageblöcke und Zeile 14 entstehen in `packages/domain/src/b5.ts` aus einem neutralen Modell (Controller, Anlagen, Feldgeräte, Objekte). Dieselbe Datei liest B5-Blätter für den Import. So prüft ein Test ohne Datenbank, dass Lesen und Schreiben zusammenpassen (T-03).

**Revisionen halten den vollen Stand.** Der Snapshot einer Revision bekommt eine Schemaversion. Version 2 enthält zusätzlich Kopfdaten des Controllers, Anlagen und Feldgeräte (Anlageteil, Apparat, Position, Raum, Text-Individuell, Zuständigkeit, BMK, Spezifikation) sowie pro Objekt Text-Fix, Text-Individuell und letzte Änderung (AU/AV). Export einer Revision liest nur den Snapshot. Revisionen der Version 1 lassen sich vergleichen, aber nicht als B5 exportieren; der Server meldet das.

**Letzte Änderung pro Objekt.** `field_device` und `bacnet_object` erhalten `changed_at` und `changed_by_code`. Der B5-Import übernimmt AU/AV; jede Änderung in InfraLink setzt Zeitpunkt und Kürzel des Kontos (FA-106: Feld «Kürzel» am Konto, sonst Teil der E-Mail vor dem @).

**B5-Import zustandslos in zwei Schritten.** Wie beim Import der Anlagedatenbank lädt der Client die Datei für den Prüfbericht hoch (`preview`) und für die Übernahme noch einmal. Der Server liest beide Male gleich und übernimmt nur, wenn die Prüfsumme der Datei der Vorschau entspricht. Es gibt keinen Zwischenspeicher, der aufzuräumen wäre. Die Übernahme läuft in einer Transaktion und schreibt ein Live-Ereignis mit Geltungsbereich (Massenänderung, ADR 0004).

## Folgen

- Die Datenbank wächst um die Exportdateien der letzten 24 h; bei 2'000 Objekten sind das wenige hundert KB pro Datei.
- Grosse Mandanten-Exporte laufen im API-Prozess. Werden sie zu gross, lässt sich der Worker ohne Codeänderung als eigener Container mit derselben Codebasis starten.
- Revisionen aus M9 (Version 1) bleiben vergleichbar; ein B5-Export dafür ist nicht möglich.
- OP-03 wurde am 20.12.2026 entschieden. XLSX genügt für die Übergabe. Bearbeitung und Stempel erfolgen in InfraLink. Die Mastervorlage dient weiterhin als Importquelle.
