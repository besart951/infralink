# 0024 · Pilotprotokoll als Verlauf im Projekt

**Status** Angenommen · FA-826, T-35, #145. Baut auf ADR 0002, 0003, 0004 und 0023 auf.

## Anlass

Die technische Probe und die verbindliche Abnahme haben unterschiedliche Beweiskraft. Ein veränderbares Formular könnte die Herkunft eines Prüflaufs, eine strittige Schrankzuweisung oder einen Abbruch im Nachhinein verdecken.

## Entscheid

- Die bereits für Projektverwaltung und Stammdatenimport zuständige Bauherrschaft erfasst den Auftrag im Projekt. Der Zugriff auf die geschützten Verweise bleibt bei dieser Rolle. Abgeschlossene Projekte behalten ihren Lesestand.
- Je Auftrag speichert das Journal als ersten Eintrag die Umgebung, den Verweis auf die vereinbarten Meldewege und Korrekturfreigaben, den Typ, die Projektzuordnung, den damaligen Schrank mit den SPS und die externen Nachweiskennungen. Die Zuweisung wird beim Öffnen des Auftrags aus dem Projekt gelesen. Die Anlagedatenbank bleibt führend. Die Quelldateien, die Kontrollkopie und die externen Zuständigkeiten werden in geschützten Ablagen verwaltet.
- Weitere Einträge nennen die erwartete laufende Version. Die Prüfung der Rolle, der Projektstatus, der letzte Stand und ein fachlich zulässiger Folgeeintrag gehören in eine Transaktion. Der Datenbankzugang der Anwendung darf die Einträge nur ergänzen. Ein gemeinsamer Projektbezug, RLS und die fortlaufende Versionsnummer schützen Zuordnung und Reihenfolge.
- Der Server leitet den aktuellen Zustand aus den Ereignissen ab. Ein offener Konflikt unterbricht den Durchlauf. Ein Rückfall und eine Wiederaufnahme sind protokollierte Entscheidungen. Die Anwendung führt keine Änderung an der Infrastruktur oder an der Quelle aus.
- Ein Live-Ereignis informiert die Bauherrschaft über den neuen Stand. Der vollständige Mandantenexport enthält auch das Pilotprotokoll. Änderungen aus einem anderen Tab überschreiben keine laufenden Eingaben. Verlauf und Audit sind über die Nummer des Eintrags verbunden.

## Folgen

Ein korrigierter Auftrag mit anderen Quellen erfordert einen neuen Lauf. Die vorherigen Stände bleiben prüfbar. Ein Verweis belegt die Zuordnung zur geschützten Ablage. Die Prüfung des Inhalts der externen Belege bleibt Aufgabe der Verantwortlichen.
