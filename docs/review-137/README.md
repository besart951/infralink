# Rückgängig und Wiederholen in der Controlleransicht (#137)

FA-554 und FA-708, Prüfung am 14.12.2026. Der lokale Verlauf umfasst bis zu
50 Schritte pro geöffneter Controlleransicht. Er enthält nur Entwurfswerte und
ihren Ausgangsstand. Der Server und die Daten anderer Benutzer bleiben unberührt.

## Bedienung

- Die Schaltflächen «Rückgängig» und «Wiederholen» stehen neben «Alle speichern».
  Ausserhalb von Texteingaben funktioniert auch Strg+Z oder ⌘Z. Strg+Y,
  Strg+Umschalt+Z oder ⇧⌘Z wiederholen den letzten zurückgenommenen Schritt.
- Im Textfeld bleiben die Tastenkürzel beim Browser. Die Schaltflächen fassen
  fortlaufendes Tippen im selben Feld bis zum Fokuswechsel zusammen.
- Eine bestätigte Excel-Vorschau zählt als ein Schritt. Eine neue Bearbeitung
  verwirft die Wiederholung. Ein Controllerwechsel beginnt mit leerem Verlauf.
- Speichern mit mindestens einem Erfolg, Verwerfen oder das Auflösen eines
  Konflikts setzen den Verlauf zurück. Nicht gespeicherte Änderungen an anderen
  Geräten bleiben als Entwürfe erhalten. Während des Speicherns pausieren die
  beiden Aktionen. Ein vollständig abgelehnter Versuch erhält den Verlauf.
- Die direkt auf dem Server ausgeführte Massenänderung aus #131 ist kein
  lokaler Entwurf. Sie lässt sich über diese Schaltflächen nicht zurücknehmen.

## Prüfung im Browser

Chrome unter Windows, 718 × 768, synthetische API und simuliertes Einfügen.
Ein Block mit zwei Zeilen und drei Spalten erzeugte vier lokale Änderungen.
«Rückgängig» entfernte sie gemeinsam. Strg+Umschalt+Z stellte alle vier wieder her.
Strg+Z und Strg+Y am Schalter wechselten erneut zwischen beiden Zuständen.

![Vier Änderungen im lokalen Entwurf](draft137.png)
![Alle vier Änderungen gemeinsam zurückgenommen](undo137.png)

Nach erneuter Rücknahme deaktivierte das Tippen von «Test» die Wiederholung.
Strg+Z im Textfeld reduzierte den Wert in diesem Browserlauf auf «T».
Strg+Umschalt+Z stellte «Test» wieder her. «Rückgängig» am Schalter stellte
den Ausgangswert «Stellung» wieder her. Nach Verwerfen und nach erfolgreichem
Speichern waren beide Aktionen inaktiv.

## Paralleländerung

Nach dem Zurücknehmen änderte die Test-API AV03 von Version 1 auf Version 2.
Wiederholen zeigte den Konflikt. Erneutes Rückgängigmachen zeigte den neuen Wert.
«Neuen übernehmen» löste den Konflikt ohne Schreibzugriff. In einem zweiten
Durchlauf mit «Meins behalten» und anschliessendem Speichern enthielt die
Anfrage die bestätigte Version 2 und den eigenen Text «Istwert».
