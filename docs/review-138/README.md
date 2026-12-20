# Persönliche Ansichten der Objektliste (#138)

## Bedienung

1. Beim Controller die gewünschten Filter setzen und «Ansichten verwalten» öffnen.
2. Spalten mit den Kontrollkästchen auswählen und mit den Pfeiltasten im Dialog
   nach oben oder unten verschieben. Der BACnet Object Name bleibt sichtbar.
   Ohne Description stehen Öffnen und gegebenenfalls Auswahl beim Objektnamen.
3. «Anwenden» zeigt die Auswahl direkt. Wer einen Namen einträgt, speichert
   mit «Speichern und anwenden» zusätzlich die Spalten und die Filter.
   Eine Ansicht ohne Filter öffnet die flache Liste aller Objekte.
4. Nach einem Neuladen die gespeicherte Ansicht im Dialog auswählen und anwenden.
   Zum Löschen den Namen wählen und den Löschvorgang bestätigen.
5. «Filter zurücksetzen» behält eine angepasste Spaltenauswahl bei.
   «Standard wiederherstellen» setzt Filter und Spalten zurück und öffnet
   die Geräteliste. Benannte Ansichten bleiben zur späteren Auswahl erhalten.

## Speicherort und Rechte

Die Namen, Spalten und Filter einschliesslich Suchbegriffen liegen im lokalen
Browserspeicher. Die Anwendung trennt diese Daten nach Mandant, Benutzer und
Controller. Es gibt keine Synchronisation zwischen Geräten oder Browserprofilen.
Personen mit Zugriff auf dasselbe Browserprofil können die gespeicherten
Daten ausserhalb der Anwendung einsehen. Beim Löschen der Websitedaten gehen
die Ansichten verloren.

Berechtigungen und Objektdaten gehören nicht zur gespeicherten Ansicht.
Es gelten dieselben Filter wie für geteilte Links. Die API liefert die Daten
und Rechte der aktuellen Sitzung. Die Spalten der Eingabetabelle im geöffneten
Feldgerät bleiben unverändert, damit die Excel-Zuordnung eindeutig bleibt.

## Browserprüfung vom 14.12.2026

Chrome mit synthetischen API-Antworten, 718 × 768 Pixel. Für «Prüfung» wurde
die Adresse vor den Typ verschoben. Description, Zustandstext und Aktiv wurden
ausgeblendet. In einem zweiten Durchlauf mit 320 CSS-Pixeln Breite hatte der
Dialog 288 Pixel Innen- und Scrollbreite. Alle drei Aktionen waren erreichbar.

![Spalten auswählen und Ansicht speichern](dialog138.png)

Nach dem Neuladen mit Leserechten enthielt die Anfrage wieder den Suchbegriff
R03Vtl14 und die Zuständigkeit P. Die fünf Spalten erschienen in der gewählten
Reihenfolge. Öffnen war erreichbar. Weder Auswahl noch Massenänderung wurden
angezeigt. Beim Zurücksetzen der Filter blieben die fünf Spalten bestehen.
Anschliessend wurde die Ansicht gelöscht und der Standard wiederhergestellt.

![Wiederhergestellte Ansicht mit Leserechten](result138.png)
