# Vollständige Feldgerätenamen · FA-551, FA-552, #180

Bei Platzmangel brechen Name und Unterzeile in der geschlossenen Zeile um. Der Gerätecode bleibt zusammen. Zum Lesen ist kein zusätzlicher Klick, Tabstopp oder Hover erforderlich. Die Unterzeile ist über `aria-describedby` mit dem Aufklappknopf verknüpft. Kurze Namen erscheinen einmal. Diese Lösung benötigt bei langen Angaben mehr Höhe und vermeidet eine Einblendung über benachbarten Zeilen.

## Messung in Chrome

Synthetische Daten in der Struktur von 228 1111 00, BAA, ohne Filter, beide Seitenleisten geöffnet. Die ersten beiden Namen sind bis auf die Endziffer identisch. Zwei weitere Geräte haben kurze Angaben. Gemessen wurden abgeschnittene Texte über vier Geräte, jeweils Code, Name und Unterzeile. Der Vergleichsstand ist #189 (`3d402d9`).

| Fenster und Schrift | Vorher | Jetzt | Bilder |
| --- | ---: | ---: | --- |
| 1366 × 768, 100 % | 4 | 0 | [vorher](before-1366-1.png) · [jetzt](after-1366-1.png) |
| 1366 × 768, 200 % | 8 | 0 | [vorher](before-1366-2.png) · [jetzt](after-1366-2.png) |
| 1920 × 1080, 100 % | 4 | 0 | [vorher](before-1920-1.png) · [jetzt](after-1920-1.png) |
| 1920 × 1080, 200 % | 4 | 0 | [vorher](before-1920-2.png) · [jetzt](after-1920-2.png) |

Bei 1366 Pixeln war der erste Name zuvor auf 137 von 544 CSS-Pixeln beschränkt. Bei normaler Schrift bleiben beide kurzen Zeilen 42 Pixel hoch. Die besonders langen Testzeilen wachsen bei 1366 Pixeln auf rund 92 Pixel, bei 1920 auf 62 Pixel. Die Textvergrösserung verdoppelt die Schriftgrössen von Code, Name, Unterzeile und Objektzähler bei gleichbleibendem Fenster.

Das Skript misst Textrechtecke, Überlauf und die Positionen von Aktionen und Zähler vor und nach Hover sowie Tastaturfokus. Es prüft, dass Hover über einem zweiten Gerät den Fokus und den ungespeicherten Wert im ersten behält. Zusätzlich prüft es [390 Pixel Breite mit Touch-Emulation](touch.png) und 320 Pixel Breite in Chrome. Ein simulierter Fingertipp auf den zweiten langen Namen öffnet genau dessen Objekte.

## Wiederholen

In `apps/web` mit `vp dev --port 5195 --strictPort` starten. In einem leeren Arbeitsverzeichnis den absoluten Pfad zu [names.js](names.js) einsetzen. Das Skript fängt die lokalen API- und Echtzeitanfragen ab. Es schreibt `names-*.png` und gibt die Messungen aus. Für die Vergleichsmessung auf #189 eine Kopie mit `const check = false` verwenden.

```sh
playwright-cli -s=names180 open about:blank --browser chrome
playwright-cli -s=names180 run-code --filename /pfad/zum/repo/docs/review-180/names.js
playwright-cli -s=names180 close
```
