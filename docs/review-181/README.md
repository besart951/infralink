# Kennzeichen und Vorlagenvergleich · FA-506, FA-552, PR-18, #181

Die Kennzeichen einer Objektzeile teilen sich eine Aktion. «ALM» steht für die hinterlegte Alarmdefinition. Eine Aussage über einen aktuell ausgelösten Alarm ist damit nicht verbunden. Bei «Abw.» unterscheidet die Kurzhilfe eigene Objekte und abweichende Felder. Im Dialog stehen die Werte des **gespeicherten Stands**. Lokale Eingaben bleiben im Entwurf.

## Protokoll

Chrome 159 unter Windows in Hell und [Dunkel](dark-flags-hover.png), synthetische Antworten für vier Objekte in der Struktur 228 1111 00, BAA. Die Rollen, die abgelehnte Abfrage und die Touch-Eingabe sind simuliert. Es gab keine Verbindung zu Produktivdaten. Eine Prüfung mit Screenreader, physischem Touchgerät oder Browser ohne native Unterstützung für `interestfor` steht aus.

| Prüfung | Beobachtung |
| --- | --- |
| [Maus, 1366 × 768](flags-hover.png) | «Abw.» zeigt Zuständigkeit, Hardware, Alarm und Abweichung. Beim Wechsel auf die Hilfe bleibt sie offen. Escape erhält die geänderte Meldeklasse 124. |
| [Tastatur](flags-detail.png) | Ein Tab von NC zu den Kennzeichen. Enter zeigt fünf Felder, darunter NC mit Vorlage 98 und gespeichertem Istwert 123. Escape gibt den Fokus zurück. |
| Objekteditor und gefilterter Treffer | Das erste Escape schliesst jeweils nur die Kurzhilfe. Editor und Eingabe bleiben bestehen. Das zweite Escape schliesst den Editor bzw. kehrt zu den Treffern zurück. |
| Optionales Objekt | Nach dem Ausschalten im Entwurf haben Detailaktion und Vergleichswerte weiterhin volle Deckkraft. Der primäre Knopf führt zurück zur Liste. |
| Datenabruf | Ein Abruf für das aufgeklappte Feldgerät, keine weiteren für seine Kennzeichen. In der frischen Trefferliste kein Detailabruf beim Laden, bei Hover oder für das eigene Objekt. Ein Abruf erst beim Öffnen des Vorlagenvergleichs. |
| Abgewiesener Vergleich | HTTP 403 führt zu einer Fehlermeldung ohne Vergleichstabelle. «Erneut laden» zeigt die Werte nach erfolgreicher Antwort. |
| [Nur Lesen, 390 × 844](flags-touch.png) | Ein Fingertipp öffnet den Dialog. Die Spalten passen in den Dialog. Ein Klick auf den schreibgeschützten Schalter lässt die Option unverändert und Speichern bleibt deaktiviert. |

## Wiederholen

In `apps/web` mit `vp dev --port 5195 --strictPort` starten. Die folgenden Befehle in einem leeren Arbeitsverzeichnis ausführen und den absoluten Pfad zu [flags.js](flags.js) einsetzen. Playwright fängt die lokalen API- und Echtzeitanfragen ab und schreibt die drei Bilder in das Arbeitsverzeichnis. Für Dunkel vor dem ersten Aufruf von `page.goto` die Zeile `await page.emulateMedia({ colorScheme: "dark" });` ergänzen und ein separates Ausgabeverzeichnis verwenden.

```sh
playwright-cli -s=flags181 open about:blank --browser chrome
playwright-cli -s=flags181 run-code --filename /pfad/zum/repo/docs/review-181/flags.js
playwright-cli -s=flags181 close
```
