# ADR 0010 · Lokaler Planeditor und Übernahme je Planposition

- Stand 26.12.2026
- Grundlage FA-801 bis FA-808, PR-22, T-17 bis T-19, ADR 0002 bis 0006

## Kontext

Vor der Vergabe einer Anlage stehen oft nur ein HLK-Prinzipschema und erste Zuordnungsvorschläge zur Verfügung. Ein Planraum oder eine Plan-BMK begründet weder eine offizielle Anlagenummer noch bestätigte I/O. Für die erste Lieferung sind lokale Auswertung, manuelle Korrektur und ausdrückliche Bestätigung je Position entschieden.

## Entscheid

Der Browser liest die PDF mit dem lokal ausgelieferten PDF.js-Worker. Die gemeinsame Fachlogik wertet Text und Geometrie aus. Koordinaten beziehen sich auf die sichtbare Seite von links oben und sind auf ihre Abmessungen normiert. Dadurch bleiben sie auch beim Zoomen und beim Drucken auf dem Symbol. Die Erkennung liefert Vorschläge. Ein fehlender Treffer kann im selben Editor ergänzt werden. Weder das Dokument noch Planinhalte gehen an Drittdienste. Die API kontrolliert Struktur, Seitenanzahl, Seitendrehung und Abmessungen der hochgeladenen Datei in einem kurzlebigen Worker mit Zeit- und Speichergrenzen. So blockiert ein defektes Dokument die Ereignisschleife der API nicht. Der Worker erhält keine Zugangsdaten.

Das bestehende PostgreSQL hält das unveränderliche Original mit der Bearbeitung im Projekt unter RLS. Die Projektberechtigung wird bei jedem Zugriff kontrolliert. Die Datei wird separat abgerufen. Die Bearbeitung erhält eine gemeinsame Versionsnummer. Lokale Entwürfe bleiben bis zur Entscheidung im Tab. Beim Speichern vergleicht der Editor die Ausgangsversion, den Entwurf und den aktuellen Stand. Änderungen an unterschiedlichen Feldern werden gemeinsam angeboten. Für jeden konkurrierenden Wert entscheidet der Benutzer einzeln. Die beiden Koordinaten einer Position und die Eckpunkte eines Umrisses bilden jeweils eine Einheit. Nur die Bestätigungsaktion darf die Zuordnung zu einem Feldgerät setzen. Eine bestätigte Verknüpfung wird ausschliesslich durch die ausdrückliche Korrekturaktion mit Versionsprüfung gelöst. Auch ein dafür neu erstelltes Feldgerät bleibt mit all seinen Objekten bestehen. Das Änderungsprotokoll enthält je geändertem Feld die alten und neuen Werte, die Zuordnung, den Zeitpunkt und das Konto. Es enthält keine PDF-Bytes. Der Verlauf ist für Schreibrollen im Projekt wie bei der Controllerhistorie abrufbar. Im administrativen JSON-Export des Mandanten stehen die vollständigen Plandaten mit dem Base64-kodierten Original.

Eine Bestätigung verknüpft ein bestehendes Gerät lesend oder erstellt ein Gerät mit der vorhandenen Materialisierung in derselben Transaktion wie die Zuordnung. Vorschau und Speichern prüfen den Projektbezug und den aktuellen Stand. Vorhandene Geräte und Objekte bleiben die Quelle für die fachliche Liste. Die Planungsausgabe entsteht aus einem gespeicherten Stand und ist von der B5- und EDE-Ausgabe getrennt.

## Folgen

Es braucht keinen externen Dokumenten- oder KI-Dienst. Der Preis ist die begrenzte automatische Erkennung von Scans und unterschiedlichen Zeichnungsstilen. Die PDF vergrössert Sicherungen, weshalb die Dateigrösse begrenzt ist. Die Sperre pro Feldgerät bleibt für tatsächliche Änderungen an einem Gerät zuständig. Das Bearbeiten einer Markierung allein ändert kein Feldgerät. Ein Vergleich mehrerer Planrevisionen folgt separat.
