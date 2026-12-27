# ADR 0019 · Technische Abnahme und Restarbeiten

Entschieden für FA-822, T-29 und #268. Grundlagen sind der Entscheid zur differenzierten Mängelverwaltung, FA-701 bis FA-704 und die Prüfprotokolle gemäss ADR 0018.

## Prüfbasis

- Ein benannter Prüfstand der SPS im aktiven Projekt, eine Prüfung oder eine Meldung eröffnet die technische Prüfung. Eine automatisch erzeugte Freigaberevision oder eine frühere, ungenutzte Übergabe eines abgeschlossenen Projekts allein verändert den bisherigen B5-Ablauf nicht. Bestehende Prüfprotokolle und Journale verlangen auch nach Projektwechsel eine Freigabe im aktiven Projekt. Die bestehende Prüfung der Excel-Regeln beim Einreichen bleibt unabhängig davon erhalten.
- Die Bauherrschaft gibt eine gespeicherte Übergabe des aktiven Projekts, die Fachquelle mit Stand, die erforderlichen Prüfarten und die Zulässigkeit von Einzelentscheiden frei. Jede Fassung bleibt erhalten. Leere Prüfarten sind keine Prüfbasis. In den freigegebenen Arten braucht jeder Punkt einen Befund. Die Menge stammt aus derselben Prüfliste wie FA-821, einschliesslich der einzelnen Anschlüsse aus AP bis AS.
- «Nicht bestanden» und «Blockiert» brauchen auch ausserhalb der Pflichtarten eine Einstufung. Schlüssel sind Übergabe und Prüfpunkt. Ein Wechsel der Prüfbasis lässt offene Mängel bestehen. Eine neue negative Prüfung öffnet den Fall erneut, hebt frühere Erledigungen und Ausnahmen auf und verlangt eine neue Beurteilung. Die alte Einstufung bleibt die Mindeststufe. Eine bestandene Nachprüfung wartet auf die ausdrückliche Bestätigung der Bauherrschaft.

## Entscheidungen

- Berechtigte können einen zusätzlichen Mangel melden und die Behebung zur Nachprüfung melden. Die Schreibrechte entsprechen ADR 0018. Im abgenommenen Zustand kann die zuständige Person mit Bearbeitungsrecht eine Behebung melden. Der freigegebene Datenstand bleibt gesperrt.
- Nur Bauherr/MTE stuft ein, weist zuständige Konten zu und schliesst nach dokumentierter Nachprüfung. Eine Einstufung lässt sich verschärfen. Eine Herabstufung eines offenen Mangels darf die Sperre nicht umgehen. Angabe der Begründung und manuelle Bestätigung sind erforderlich. Für Befunde im aktiven Projekt ist ein neuer bestandener Prüfeintrag desselben Punkts erforderlich. Für manuelle Meldungen und frühere Projekte dokumentiert die Bauherrschaft die eigene Nachprüfung direkt am Mangel, ohne ein archiviertes Protokoll zu bearbeiten.
- Kritische offene Mängel und fehlende Einstufungen sperren. Wesentliche Mängel verlangen vor der Abnahme die Behebung oder einen ausdrücklich zugelassenen, begründeten Einzelentscheid der Bauherrschaft. Der Entscheid gilt nur für die freigegebene Kriterienfassung und die beurteilte Situation. Geringfügige Restarbeiten brauchen eine Frist und ein zuständiges Konto mit gegenwärtigem Zugriff. Für einen wesentlichen Mangel entscheidet die freigegebene Ausnahmeregel. Wird dazu eine Restarbeit vereinbart, erfasst die Bauherrschaft auch hier Konto und Frist gemeinsam. Bei der Nachführung nach Abnahme darf die vereinbarte Zuständigkeit oder Frist einer offenen Restarbeit nur ersetzt werden. Hinweise sperren nicht. Überschrittene Termine werden kenntlich gemacht.
- Der Projektwechsel gibt früheren Beteiligten keinen Zugriff auf das neue Projekt. Offene Mängel früherer Projekte prüft die Bauherrschaft weiterhin. Fremde Verläufe bleiben für andere Konten unsichtbar. Ein Projektwechsel ist keine Freigabe.

## Speicherung und Übergang

Das Journal ist nur ergänzbar. Es verweist über Mandant, SPS und Übergabe auf den Ausgangsstand. Die aktuelle Sicht entsteht aus den gespeicherten Entscheidungen und Prüfständen. Schreibzugriffe schützen den gelesenen Stand mit Versionsvergleich unter derselben SPS-Sperre wie der Statusübergang. Voraussetzungen, Mitgliedschaften und Zuständigkeiten werden auf dem Server geprüft. Live-Ereignisse folgen der Sichtbarkeit der Prüfprotokolle.

Die bestehende Aktion «Abnehmen» verlangt im technischen Ablauf die geprüfte Vorschau. Bei einem inzwischen geänderten Stand ist erneute Prüfung nötig. Nur Bauherr/MTE bestätigt. In derselben Transaktion entstehen Status, benannte Revision, SPS-Übergabe und der Nachweis der damaligen Entscheidung. Die Nachverfolgung ändert weder diesen Nachweis noch die BACnet-Objekte. Alle Änderungen sind mit Grund, Konto und Serverzeit nachvollziehbar.
