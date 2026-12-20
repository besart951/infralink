# Stabile Eingabefelder in der Objektzeile · FA-554, PR-14, #178

Chrome mit synthetischen Daten in der Struktur von 228 1111 00, Controller BAA, R03Vtl14 und vier Objekten. AV01 hat drei abweichende Vorlagenwerte. Die Werte 123 und 124 prüfen das Eingabeformat. Eine Freigabe gegen den B3-Katalog ist damit nicht verbunden.

## Vergleich mit #187 (f39e1da)

Alle Masse in CSS-Pixeln, gerundet auf eine Nachkommastelle. Die Pfeile zeigen den Wechsel von 123 auf 999. Der Versatz ist der Abstand zwischen höchster und tiefster Feldoberkante bei 999. NC-x wird relativ zur linken Tabellenkante gemessen, unabhängig vom Scrollstand.

| Fenster und Zoom | Höhe vorher | Höhe jetzt | Tabellenbreite vorher | Tabellenbreite jetzt | NC-x vorher | NC-x jetzt | Versatz vorher / jetzt | Bilder |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1366 × 768, 100 % | 98,3 → 134,6 | 74,9 → 74,9 | 883,9 → 904,3 | 1049,9 → 1049,9 | 659,4 → 659,4 | 739 → 739 | 64,1 / 0 | [vorher](before-1366-1.png) · [jetzt](after-1366-1.png) |
| 1920 × 1080, 100 % | 76,3 → 86,8 | 74,9 → 74,9 | 1240 → 1240 | 1225 → 1225 | 962,6 → 834,3 | 893,6 → 893,6 | 29,2 / 0 | [vorher](before-1920-1.png) · [jetzt](after-1920-1.png) |
| 1366 × 768, 200 % | 98,3 → 134,6 | 74,9 → 74,9 | 883,9 → 904,3 | 1049,9 → 1049,9 | 659,4 → 659,4 | 739 → 739 | 64,1 / 0 | [vorher](before-1366-2.png) · [jetzt](after-1366-2.png) |
| 1920 × 1080, 200 % | 76,3 → 134,6 | 74,9 → 74,9 | 928 → 928 | 1049,9 → 1049,9 | 696,9 → 671,8 | 739 → 739 | 64,1 / 0 | [vorher](before-1920-2.png) · [jetzt](after-1920-2.png) |

Bei 100 % sind beide Seitenleisten offen. 200 % sind durch halbierte CSS-Fläche und Gerätefaktor 2 emuliert. Die Bilder zeigen den CSS-Ausschnitt. Bei dieser Breite öffnen sich Explorer und Katalog einzeln über der Seite. Beide werden vor der Messung geöffnet und mit Escape geschlossen. Schmale Fenster benötigen durch die reservierten Eingabebreiten mehr horizontalen Scrollweg. Nur die Tabelle scrollt dabei seitlich.

## Wiederholen

Im Verzeichnis `apps/web` den Entwicklungsserver mit `vp dev --port 5195 --strictPort` starten. In einem leeren Arbeitsverzeichnis mit installiertem Playwright CLI und Chrome ausführen. Den Pfad zur Datei [measure.js](measure.js) absolut einsetzen.

```sh
playwright-cli -s=nc178 open about:blank --browser chrome
playwright-cli -s=nc178 run-code --filename /pfad/zum/repo/docs/review-178/measure.js
playwright-cli -s=nc178 close
```

Das Skript fängt die lokalen API-Aufrufe und den Echtzeitkanal ab. Es schreibt vier Bilder als `nc-*.png` und gibt die Messungen aus. Zum Vergleich auf dem Ausgangsstand eine Kopie mit `const check = false` ausführen.

Die Prüfung umfasst Tab von Text fix über Zustandstext zur NC, Entwurf, einen und zwei gleichzeitige Fehler, Zurückscrollen nach links, Strg+S zum ersten Fehler bei unverändertem und gewechseltem Fokus, Korrektur und langen Text. Sie vergleicht je Zeile Feldpositionen, Vorlagenhinweise, Spaltenbreiten und Zeilenhöhe. Sie prüft Fokus, Sichtbarkeit und abgeschnittenen Fehlertext. In einem zusätzlichen Durchlauf mit langen Vorlagenwerten und Präfixen blieb die Eingabezeile in allen vier Varianten stabil. Die Texte dürfen dabei über mehrere Zeilen umbrechen.
