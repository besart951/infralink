# Arbeitsbereich mit langen Namen (#132)

Browserprüfung für FA-551, FA-552 und FA-555 vom 14.12.2026 in Chrome unter Windows.
AppShell und ControllerView liefen mit synthetischen Antworten. Die beiden Testgruppen
enthalten einen langen Satz und ein zusammengesetztes Wort ohne Leerzeichen.

## Ablauf

1. Vier AV-Objekte filtern. Den ersten Baumeintrag fokussieren und den Mauszeiger
   auf den zweiten bewegen. Beide Namen und Zähler bleiben vollständig lesbar.
2. Die berechnete Schriftgrösse der vorhandenen Elemente auf 150 % setzen.
   Das simuliert Textvergrösserung bei konstantem Fenster. Den Tabellenbereich
   bis zur letzten Spalte scrollen und die rechte Kante von «Aktiv» prüfen.
3. «AT Funktionen» anklicken, den Explorer per Enter ausblenden. Zuerst die
   Vorlagen, danach den Explorer wieder einblenden. Beide Ansichten behalten ihre Inhalte.
4. Zusätzlich bei 1100 und 900 px die Vorlagen als Schublade öffnen. Nach Escape
   liegt der Fokus wieder auf dem Schalter im Header.

## Breite der Hauptspalte in CSS-Pixeln

| Fenster | Beide offen | Nur Explorer | Nur Vorlagen | Beide zu |
| --- | ---: | ---: | ---: | ---: |
| 1366 × 768 | 718 | 1078 | 1006 | 1366 |
| 1920 × 1080 | 1272 | 1632 | 1560 | 1920 |

Bei 1366 × 768 und 150 % Schrift benötigt die Tabelle mit beiden Leisten 884 px
bei 686 px Innenbreite. Nur die Tabelle scrollt horizontal. Die letzte Spalte
ist erreichbar. Bei einer ausgeblendeten Leiste passen alle Testspalten ins Bild.
Bei 1920 × 1080 passen sie auch mit beiden Leisten. Breitere Daten können weiterhin
horizontales Scrollen erfordern.

## Screenshots mit 150 % Schrift

![1366 × 768 mit beiden Leisten](large1366.png)
![1366 × 768 mit ausgeblendeten Vorlagen](left1366.png)
![1920 × 1080 mit beiden Leisten](large1920.png)
