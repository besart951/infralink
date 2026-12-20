# B2 im Rückvergleich von D und AO

Stand 14.12.2026 · #125 · T-03 und PR-14 · Entscheid durch MTE offen

## Ergebnis im Referenzprojekt

Von 1’890 Objektzeilen tragen 571 eine numerische Referenz in AO. Im Rückexport stimmen alle 571 Nummern mit dem jeweiligen Zustandstext in D und der ausgegebenen B2-Beilage überein. Die gespeicherten Werte in D stimmen für alle über den Namen vergleichbaren Objektzeilen überein. Die Umbenennung aus #122 bleibt separat zu prüfen.

| Fälle | Befund | Offene Entscheidung |
| ---: | --- | --- |
| 14 | Die ursprüngliche Nummer fehlt in der Zielversion. Die andere Nummer verweist auf dieselben fünf Zustände in identischer Reihenfolge. | Akzeptiert MTE diese versionsbedingte Umnummerierung für T-03 und den GMS-Import? |
| 1 | Bereits im Ausgangsblatt verweist AO auf eine andere Zustandsfolge als D. Der Export folgt D und verwendet eine dazu passende Nummer. | MTE muss die fachlich richtige Liste bestätigen. Bei abweichender Entscheidung D und AO gemeinsam berichtigen. |
| 1 | D ist leer. Die Quellformel in AO liefert einen Excel-Fehler. Der verwendete Leser liefert dafür eine leere Zelle. Beide Exportzellen bleiben leer. | Fehler in der Quelldatei prüfen. Der Export enthält weder eine künstliche Zustandsliste noch einen ungültigen Verweis. |

Die 15 geänderten Nummern bleiben im Rückvergleich des regulären Exports sichtbar. Die [Referenzausgabe](b5-restvergleich.md) erhält die historischen Verweise und ergänzt fehlende B2-Nummern aus der Quelldatei. Die zwei weggefallenen Unterschiede betreffen das leere Zellenpaar. Die Quellformel wurde lokal separat geprüft. Der Vergleich liest gespeicherte Werte und kann den Fehlerwert nicht von einer leeren Zelle unterscheiden.

## Technische Prüfung

Den [lokalen Rückvergleich](../README.md#b5-rückvergleich-t-03) ausführen. Der Bericht löst die Quellnummer im B2-Blatt der Liste und die Zielnummer in der Beilage des tatsächlichen Exports auf. Die Prüfung umfasst auch unveränderte Nummern. Im Abschnitt `b2.changes` stehen beide Zustandsfolgen je geändertem Verweis. Die Einzelwerte und Quelldateien bleiben lokal.

Die Migration 0022 ergänzt optionale Angaben zum ursprünglichen Verweis und zu leeren Zellen. Ohne erneuten Import lassen sich verlorene Informationen aus alten Datenbeständen nicht rekonstruieren. Bei mehreren passenden Nummern bevorzugt der Export eine weiterhin gültige Quellnummer. Andernfalls verwendet er die kleinste passende Nummer des Projektkatalogs. Ohne passenden Eintrag gibt er keine Nummer aus. PR-14 bleibt wirksam.

## Freigabe

- [ ] Entscheide für die drei Fallgruppen mit Datum und Katalogversion in #125 dokumentieren.
- [ ] Bei abweichender fachlicher Zuordnung die Quelldaten korrigieren und den Rückvergleich wiederholen.
- [ ] Die Zielnummern beim GMS-Test gemäss #143 bestätigen.
