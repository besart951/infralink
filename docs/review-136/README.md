# Excel-Zellen in einen Entwurf übernehmen (#136)

**Stand vom 14. Dezember 2026** · Technisch geprüft mit synthetischen Daten.
Die Abnahme durch Pilotanwender steht aus.

## Einfügen im Feldgerät

1. Die Objekttabelle eines Feldgeräts öffnen und in das erste Zielfeld klicken.
   Die Reihenfolge lautet «Text fix», «Zustandstext», «Meldeklasse». Die erste
   eingefügte Zelle beginnt genau im gewählten Feld. Die folgenden Zeilen gehen
   der Reihe nach an die nächsten Objekte desselben Geräts.
2. Einen Bereich mit mehreren Zellen ohne Kopfzeile kopieren und mit Strg+V
   einfügen. Die Vorschau zeigt Quellposition, Adresse, Feld, bisherigen Wert und
   neuen Wert. **Leere Zellen löschen vorhandene Werte.** Ein abschliessender
   Zeilenumbruch beendet die letzte Zeile. Ein einzelner Text ohne Tabulator oder
   Zeilenumbruch wird weiterhin direkt im Eingabefeld bearbeitet.
3. Die Zuordnung prüfen. Bei fehlenden Rechten, einer Sperre, einem veränderten
   Objekt oder einem ungültigen Feld bleibt der gesamte Bereich gesperrt.
   Abweichende eigene Entwürfe zuerst speichern oder verwerfen. Mit Escape oder
   «Abbrechen» schliessen und gegebenenfalls den Quellbereich anpassen.
4. «Übernehmen» ändert nur den lokalen Entwurf. Erst «Alle speichern» sendet ihn
   mit der bisherigen Geräteversion an den Server. Weitere fachliche Prüfungen
   beim Speichern bleiben wirksam.

## Browserprüfung

Chrome unter Windows, 718 × 768, React StrictMode, simulierte Zwischenablage
und Test-API. Im Eingabefeld «Text fix» bei AV03 zwei Zeilen mit drei Spalten
eingefügt. AV03 verliert seinen Zustandstext, AV04 erhält «Ein;Aus». Eine leere
Meldeklasse bleibt unverändert. Escape liess «Stellung» bestehen. Nach Übernahme
waren fünf Felder markiert und noch kein Schreibaufruf erfolgt. Erst nach
«Alle speichern» enthielt die Anfrage die Änderungen an AV03 und AV04.
AV01 und AV02 blieben unverändert.

![Sechs Zellen und fünf Änderungen vor der Übernahme](paste136.png)

Ein fehlender B2-Eintrag, Meldeklasse 999 und die berechnete Spalte «Flags»
blockierten gemeinsam die Übernahme. In einem separaten Durchlauf sperrte ein
simulierter zweiter Benutzer während der Vorschau alle sechs Zellen.

![Blockierte Übernahme mit Gründen je Zelle](errors136.png)

## Offene Entscheidungen für den Pilot #98

| Frage | Vorschlag für den Test | Rückmeldung der Pilotanwender |
| --- | --- | --- |
| Welche Daten werden regelmässig eingefügt? | Drei Eingabespalten innerhalb eines Geräts | offen |
| Wie sollen Leerzellen behandelt werden? | Als Löschen ausweisen und bestätigen | offen |
| Wie mit fehlerhaften Zellen umgehen? | Gesamten Bereich anhalten | offen |
| Welche Grösse wird benötigt? | Maximal 500 Zellen und 200’000 Zeichen je Einfügevorgang | offen |
| Werden kombinierte Zellen oder mehrzeilige Texte benötigt? | Umbrüche und Tabs innerhalb einer Excel-Zelle als Fehler zeigen | offen |

Für die Abnahme je Test Rolle, Datum, Anzahl Zeilen und Spalten, erwartetes und
beobachtetes Ergebnis sowie Entscheid festhalten. Keine Originalinhalte anhängen.
