# Zustände der Inline-Felder · FA-554 und PR-14

Chrome bei 1366 × 768, beide Seitenleisten offen. Synthetische Daten in der Struktur von 228 1111 00, BAA, R03Vtl14, AV01 und AV02. Keine Verbindung zu einem echten Projekt. Der Serverfehler ist eine nachgebildete HTTP-422-Antwort mit B2- und B3-Befund. Der Test prüft den tatsächlich gesendeten Inhalt. Die fachliche Katalogprüfung selbst ist nicht Gegenstand der Browsermessung.

| Darstellung | Fehler vor #179 | Zwei lokale Fehler | Zwei Serverbefunde |
| --- | --- | --- | --- |
| Hell | [999](old-light.png) | [999 und 888](local-light.png) | [B3 und B2](server-light.png) |
| Dunkel | [999](old-dark.png) | [999 und 888](local-dark.png) | [B3 und B2](server-dark.png) |

Auf #188 verwendeten 124 und 999 in beiden Darstellungen dieselbe Rahmenfarbe. Jetzt bleibt der innere Entwurfsstrich beim Fehler sichtbar. Der äussere Rahmen wird rot und gestrichelt. Ein eigener Ring zeigt den Fokus. Die Korrektur auf 124 entfernt die lokale Fehlermarkierung, die Rückkehr zum Ausgangswert 123 auch die Entwurfsmarkierung.

## Gemessene Mindestkontraste

| Markierung | Hell | Dunkel |
| --- | ---: | ---: |
| Hover und Schreibschutz | 7.03 | 6.91 |
| Fokusring | 6.09 | 6.96 |
| Entwurfsrahmen und Innenstrich | 4.56 | 11.70 |
| Fehlerrahmen und Fehlertext | 5.88 | 6.40 |

Verhältnis jeweils zu 1, auf zwei Dezimalstellen abgerundet. Das Skript liest berechnete sRGB-Farben im Browser aus und vergleicht die relative Leuchtdichte. Für den Rahmen zählt der niedrigere Kontrast zu Innen- und Aussenfläche, für den Ring die Aussenfläche, für Innenstrich und Text der jeweilige Hintergrund. Grenzwerte sind 3 für Markierungen und 4.5 für den Text. Der Normalzustand hat einen transparenten Rahmen. Schreibschutz wird am selben Feld über die native Eigenschaft `readOnly` simuliert und separat im Komponententest gerendert.

Die Prüfung umfasst Maus, Tab, Speichern per Klick und Strg+S, Fokus beim ersten Formatfehler, unabhängige Korrekturen sowie die Verknüpfung über `aria-describedby`. Die DOM-Prüfung schliesst eine zweite Live-Region am Fehlertext aus. Wenn der Fokus bereits auf dem Formatfehler liegt oder die API einen Fehler meldet, prüft das Skript eine einzelne zentrale Meldung. Der emulierte Windows-Kontrastmodus behält Doppellinie, gestrichelten Rahmen und Fokus. Die tatsächliche Sprachausgabe eines Screenreaders wurde nicht geprüft.

Zusätzlich wurde die Antwort im Browser zurückgehalten und währenddessen die Meldeklasse korrigiert. Die verspätete Ablehnung markierte nur noch den offenen B2-Fehler. Die Schreibweisen 124 und 0124 bleiben für dieselbe B3-Ablehnung gleichwertig. Komponententests prüfen zwei Hinweise an einer Zelle und die Korrektur einer zu langen Description über beide Textbestandteile.

## Nachprüfung am 20.12.2026

Die fünf Browserläufe #178 bis #182 verwenden jetzt die Zähler je Controller und Anlage aus FA-551. Chrome 159 hat die bisherigen Prüfungen und zwei zusätzliche Fälle bestanden.

- Wiederholtes Strg+S im ungültigen Feld zeigt eine einzelne Meldung. Die nächste Eingabe schliesst diese Meldung. Der andere Feldfehler bleibt sichtbar.
- Bei einem verzögerten PUT für Klasse 124 wurde im selben Feld wieder 123 eingetragen. Die Anwendung blockierte einen zweiten Versand bis zur Antwort. Beim Eintreffen der Antwort blieben das Eingabefeld und der Fokus erhalten. Erst das nächste Strg+S sendete 123 mit Version 2. Der Test kontrolliert beide Anfragen und den anschliessend leeren Entwurf.

## Wiederholen

Unter `apps/web` mit `vp dev --port 5195 --strictPort` starten. In einem leeren Arbeitsverzeichnis den absoluten Pfad zu [states.js](states.js) verwenden. Das Skript schreibt vier Bilder und gibt pro Zustand die Kontraste für Rahmen, Ring, Innenstrich und Text in dieser Reihenfolge aus.

```sh
playwright-cli -s=states179 open about:blank --browser chrome
playwright-cli -s=states179 run-code --filename /pfad/zum/repo/docs/review-179/states.js
playwright-cli -s=states179 close
```

## Nachprüfung am 21.12.2026

Nach der Korrektur eines abgewiesenen Feldes prüft das Skript auch, dass die alte Servermeldung verschwunden ist. Dasselbe gilt für eine verspätete Antwort, wenn die Person bereits weiterarbeitet. Ein manuelles Schliessen entfällt. Zusätzlich wurden [beide Konfliktentscheidungen](../mehrbenutzerpruefung.md) mit zwei echten Sitzungen geprüft.
