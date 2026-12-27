# 0012 · Freigegebene Zusatzbeschriftungen am Feldgerät

Angenommen für FA-815, T-22, #261. Ergänzt ADR 0002 bis 0004 und 0011.

## Grenze

Die Bauherrschaft pflegt ein Profil dort, wo sie es prüfen kann, am konkreten Feldgerät. Mehrere Profile ergeben mehrere unabhängige Beschriftungen. Die offizielle Namensbildung, Excel-Spalten, BMK und Planverknüpfungen haben keinen Rückkanal aus dieser Anzeige. Eine Raum-Nr. kommt nur vom bestätigten Feldgerät. Weder Geschoss noch Anlageteil ersetzen sie.

## Entscheidung

- Geltung im Mandanten, im offenen Projekt des Schaltschranks oder auf der SPS. Der Server prüft den Schrankzugriff und leitet das Projekt aus der Zuordnung ab. Eine Projektfassung folgt dem Schrank nicht ins nächste Projekt.
- Für die Freigabe braucht es das bestehende Katalogrecht, Richtlinie oder Liste mit Ausgabestand und Fundstelle, ausdrückliche Bestätigung und eine vollständige Vorschau. Das ist eine fachliche Bestätigung durch die berechtigte Person. Kein Abgleich mit einem externen Dienst und keine mitgelieferten vermeintlichen Kundenvorgaben.
- Die Reihenfolge und die Trennzeichen vor belegten Teilen sind explizit. Stellenzahlen sind Mindestbreiten für Zahlen. Ein Wert wird nie gekürzt. Optionale leere Teile entfallen einschliesslich des Trennzeichens. Bei fehlenden Pflichtwerten bleibt die Beschriftung offen.
- Entwürfe bleiben im Tab. Die API prüft den gespeicherten Gerätestand und die dargestellte Ausgabe nochmals. Profilreihe und Fassung sind getrennt. Eine neue Freigabe benennt die letzte Fassung, schreibt eine weitere Zeile mit Zeit und Konto und behält die Geltung. Eindeutige Indizes entscheiden auch bei parallelen Veröffentlichungen. Die App-Rolle kann freigegebene Fassungen weder ändern noch löschen.
- Jede Veröffentlichung schreibt Protokoll und Live-Ereignis in derselben Mandantentransaktion. Die Quelle auf der Beschriftung ist für alle im jeweiligen Geltungsbereich lesbar. Es werden keine Beispieldaten des Prüfgeräts im Profil veröffentlicht. Alte Fassungen bleiben auswählbar und zeigen die Berechnung für den heutigen Gerätestand. Das Planarchiv hat weiterhin seine eigenen eingefrorenen Gerätewerte.
