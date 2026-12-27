# ADR 0018 · Prüfprotokolle je SPS-Übergabe

Entschieden für FA-821 und T-28. Grundlage sind die Entscheide zu #256 und die eingefrorenen Übergaben gemäss FA-818.

## Datenstand

- Ein Prüfprotokoll gehört zu genau einem gespeicherten Übergabestand mit Mandant und SPS. Eine benannte Übergabe und eine SPS-Revision bei Freigabe oder Abnahme sind im Wähler unterscheidbar. Die Prüfung ändert weder die Übergabe noch das Feldgerät. Es gibt keinen Kontakt zur Anlage.
- Die Prüfliste folgt den damals gespeicherten Blättern. Stabile IDs unterscheiden Feldgerät, BACnet-Objekt, Anschluss je Objekt, Typ und laufender Nummer, ungebundene Modulkanäle sowie Prüfhandlung mit erwartetem Ergebnis. Belegte Kanäle stehen am Anschluss. Ein fehlender Anschluss bleibt sichtbar. Mehrere Fundstellen eines Geräts vervielfachen es nicht.
- AP bis AS bestimmen die Anschlusszahlen. Die Liste blättert auch durch grosse offene Folgen einzeln. Die Ausgabe fasst nur aufeinanderfolgende noch ungeprüfte Stellen langer Folgen zusammen und nennt ihre Anzahl.
- Eine Sammelspeicherung ergänzt einen unveränderlichen Prüfstand. Jeder Eintrag enthält Ergebnis, Kommentar, Konto mit damaligem Anzeigenamen und Serverzeit. Eine Nachprüfung ergänzt den Verlauf. «Ungeprüft» ist die Abwesenheit eines Eintrags. Bei «Nicht bestanden» und «Blockiert» ist ein Kommentar erforderlich. Kein Ergebnis entsteht durch die Übernahme von Projektdaten.
- Versionen werden je Übergabe fortlaufend vergeben. Die API prüft Änderungen je Prüfpunkt seit der gelesenen Version unter derselben SPS-Sperre wie beim Statuswechsel. Andere Prüfpunkte bleiben erhalten. Bei gemeinsamen Änderungen ist die Entscheidung im eigenen Tab erforderlich.

## Rechte und Belege

- Zugriff wie bei der Übergabehistorie. Nur Bauherr/MTE sieht auch andere Projekte der SPS. Ein reines Lesekonto hat keinen Zugriff auf Verlauf und Fotos. Die Schreibprüfung gilt für die aktuelle Projektzuordnung. Planer prüfen im Entwurf, Unternehmer in der Ausführung, Bauherr/MTE auch bei der Abnahme und Nachprüfung. Abschlüsse der Projektdaten bleiben geschützt.
- Das Browserformular verkleinert ein optionales Foto je Ergebnis vor dem Senden. Die API begrenzt, decodiert und erzeugt das Bild als JPEG ohne ursprüngliche Metadaten neu. Fotos bleiben in PostgreSQL und werden einzeln nach erneuter Zugriffsprüfung abgerufen. Keine Fotos in Listen, Live-Ereignissen oder Auditdaten. Die Ausgaben enthalten die Referenz zum Beleg im berechtigten Verlauf.
- Wählbare Prüfstände enthalten alle bis zu dieser Version gespeicherten Ergebnisse. Die PDF- und Excel-Dateien nennen Ausgangsstand, Fortschritt, Prüfpunkte und Verlauf. Entwürfe bleiben ausschliesslich im Tab. Die Freigabe nach FA-822 ist eine eigene Entscheidung der Bauherrschaft.
