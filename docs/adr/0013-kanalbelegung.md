# 0013 · Manuelle Kanalbelegung der SPS

Angenommen für FA-816, PR-20, T-23 und #262. Ergänzt ADR 0002 und 0004.

## Bedarf und Belegung

Excel AP–AS bestimmt pro materialisiertem BACnet-Objekt den Bedarf. Die Identität eines Punktes besteht aus Objekt-ID, Typ und Nummer innerhalb dieses Typs ab 1. Ein DO und ein DI desselben BO01 sind verschieden. MI01 kann zugleich drei DI beanspruchen. Namen, Vorlagen und Planpositionen ergeben keine zusätzliche Hardware. Die SPS umfasst auch die untergeordneten MS/TP-Geräte.

Ein Modul hat eine stabile Identität, eine Bezeichnung und einen Steckplatz innerhalb der SPS. Die erfassten Kanäle ergeben die Kapazität pro Typ. Eine Klemme und eine Anschlussbezeichnung sind eigenständige Angaben, bei fehlenden Werten bleibt die Zuordnung erkennbar offen. Jeder Kanal behält beim Umnummerieren eine stabile ID. Ein Kanal ist frei, als Reserve gesperrt oder einem einzelnen passenden Punkt zugeteilt. Ein Punkt hat höchstens einen Kanal. Die Auswahl bleibt ausschliesslich manuell.

## Schutz und Geschichte

Eine Belegung ist ein eigener Arbeitsstand pro SPS. Die vorhandenen Rechte für Struktur im Entwurf und Ausführungsdaten in Phase 5 gelten. Während Prüfung, Freigabe oder Abnahme kann niemand schreiben. Schreiben sperrt den Controller in derselben Transaktion wie die Versionsprüfung. Weder Feldgeräte noch BACnet-Objekte werden geändert. Ein Geräteentwurf und eine Planmarkierung haben keinen Einfluss auf den gespeicherten Bedarf.

Die API vergleicht neben der letzten Belegung auch den Fingerabdruck des aktuellen Objektbedarfs. Änderungen eines identifizierenden Felds, einer Menge oder einer Quelle verlangen eine erneute Prüfung. Entfällt ein belegter Punkt später, bleibt sein bisheriges Ziel bis zur ausdrücklichen Korrektur als ungültig sichtbar. Eine gleichlautende Kennzeichnung führt nie zu einer neuen Zuordnung.

Ein Trigger hält je gültiger Belegungsfassung eine Abnahme der Mengen und den Entfall von Objekten in derselben Transaktion fest. Die kleinste Zwischenmenge entwertet höhere belegte Nummern auch dann, wenn sich die Menge wieder erhöht. Der nächste gespeicherte Stand muss solche Ziele lösen. Erst anschliessend sind diese Punkte wieder wählbar. Die historischen Fassungen selbst bleiben unverändert. Die API liefert Lesenden keine früheren Objektnamen.

Im offenen Tab werden Modul und Kanal über ihre ID verglichen. Unabhängige Änderungen werden in einer Vorschau kombiniert. Bei konkurrierenden Änderungen an einem Feld und bei Löschen gegen Bearbeiten wählt die bearbeitende Person pro Konflikt einen Wert. Bei geändertem Bedarf wird der neue Stand ausdrücklich bestätigt. Beim Wechsel der Berechtigung entfällt die Schreibmöglichkeit.

Jedes Speichern legt eine unveränderliche Fassung samt damaligem Bedarf an. Audit und Outbox enthalten Identität und Stand, die Historie ist über das bestehende Historierecht einsehbar. Das Arbeitsblatt für die Belegung bleibt getrennt von B5 und EDE. Der Mandantenexport enthält alle Belegungsstände. Herstellerkatalog, automatische Zuteilung und SPS-Kommunikation sind ausserhalb dieses Entscheids.
