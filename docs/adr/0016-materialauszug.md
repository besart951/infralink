# 0016 · Artikelkatalog und Materialauszug

Angenommen für FA-819 und T-26. Ergänzt ADR 0002, 0003, 0011 und 0013.

## Artikel

Die Katalogrolle veröffentlicht eine geprüfte Fassung pro Hersteller und Artikelnummer. Frühere Freigaben bleiben unveränderlich. Typ, Mengeneinheit, Datenblatt, Lieferant und Preisreferenz stehen am Artikel. Die Preisreferenz bezeichnet einen Schlüssel. Einkaufspreise, Rabatte und Ansätze gehören zur geschützten Firmenkalkulation. Ein Datenblatt ist eine Quellenangabe. InfraLink ruft keine fremden Adressen ab.

Zubehör mit Menge pro Einheit und zulässige Alternativen zeigen auf konkrete freigegebene Artikelfassungen. Das Projekt wählt eine Alternative und jedes gewünschte Zubehör ausdrücklich. Ein Wechsel verwirft die frühere Zubehörauswahl. Kein rekursives Hinzufügen, keine automatische Ersetzung. Neue Fassungen ändern bestehende Zuordnungen nicht.

## Herkunft und Mengen

Die Zuordnung im Projekt verwendet die bestehende Rollen- und Phasenregel der Projektvorlagen. Eine Speicherung bildet einen benannten, unveränderlichen Stand mit den damals bestätigten Quellen und Katalogfassungen. Frühere Stände unterliegen dem Historierecht. Der aktuelle Materialauszug ist lesbar für Projektberechtigte. Die Zuordnung ändert weder B5 noch die Geräte oder deren Sperren.

- Bestätigte und geschätzte Mengen an Feldgeräten und Modulen sind getrennt. Dasselbe Gerät kann in mehreren Plänen vorkommen. Als Ziel zählt ausschliesslich seine Geräte-ID. Ein Modul ist am Controller durch die Modul-ID identifiziert.
- Eine noch nicht verknüpfte aktive Planposition kann als Schätzung dienen. Sobald sie verknüpft oder archiviert wird, gehört sie zu den offenen Zuordnungen. Eine Person prüft und korrigiert den Bezug vor dem nächsten Stand.
- Manuelle Zeilen verlangen einen eigenen Vermerk. An einem Ziel ist ein bestimmter Artikel nur einmal direkt zulässig. Die gewünschte Menge steht in dieser Zeile. Verschiedene Artikel und Zubehör dürfen dasselbe Ziel haben.
- Mengen werden als ganze Tausendstel je Einheit gerechnet. Ein Ergebnis ausserhalb dieser Genauigkeit erfordert eine Mengenprüfung. Es gibt keine stille Rundung und keinen automatischen Aufschlag.

Der Auszug trennt Hauptartikel und explizit gewähltes Zubehör. Er summiert nach konkreter Artikelfassung, Einheit und Mengenart. Beim Vergleich behält jede Fassung ihre eigene Zeile. Eine geänderte Zuordnung darf bei einem Parallelkonflikt nur als ganze Position übernommen werden. Ein Vergleich gibt Mehr- und Mindermengen getrennt aus. Der Auszug als ein gemeinsamer Entwurf umfasst höchstens 20'000 Zeilen und 20 MiB je Speicheranfrage. Keine Bestellung, keine Lagerbewegung und kein Eingriff in die Anlagedatenbank.
