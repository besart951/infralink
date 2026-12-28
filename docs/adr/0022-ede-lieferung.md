# 0022 · Versionierte EDE-Lieferung

**Status** Angenommen für FA-824 und T-33, [#142](https://github.com/besart951/infralink/issues/142).

## Ausgangslage

Der Exportauftrag nach ADR 0005 liefert eine zeitlich begrenzte Arbeitskopie. Das GMS braucht für seinen Rückvergleich die genaue, freigegebene Lieferung. Eine SPS-Revision kann älter als die Instanzklärung sein.

## Entscheid

- Die bestehende EDE-Erzeugung liefert ein Paket mit vier CSV-Tabellen aus dem B5-Arbeitsmodell. Die Prüfausgabe mit Vorschlägen bleibt verfügbar. Für die Übergabe ist zusätzlich jeder aktuelle Objektbezug nach ADR 0021 nachzuweisen.
- Eine Vorbereitung speichert die erzeugten Bytes des Archivs zusammen mit den Prüfsummen und der geordneten Vergleichsgrundlage in der Mandantendatenbank. Die CSV-Dateien liegen im Archiv. Diese Darstellung ist auch bei Restore und Export unabhängig vom lokalen Dateisystem.
- Die SPS ist der Sperrbereich für die fortlaufende Nummer. Das Vorbereiten liest den Bestand in einer konsistenten Transaktion. Ein eigener unveränderlicher Eintrag der Bauherrschaft gibt genau die ausgewählte Nummer und Prüfsumme frei. Vorbereitungen und Freigaben haben RLS, Audit und einen eigenen Eintrag in der Outbox je Vorgang.
- Eine bestehende SPS-Revision wird als zeitlicher Bezug gespeichert. Der Paketinhalt ergibt sich aus dem bei Vorbereitung gespeicherten Arbeitsstand. Die spätere Auslieferung liest ausschliesslich das gespeicherte Paket.
- Der Vorschlag gibt weder eine Produktschnittstelle noch das Zielsystem frei. Eine spätere Änderung des Formats lässt alte Lieferungen unverändert.

## Folgen

Für eine erneute Lieferung wird ein neuer Stand vorbereitet. Die Ablage benötigt Platz pro Paket. Ein nachträglich gelöschter Exportauftrag oder eine geänderte Vorlage beeinflusst den Nachweis nicht. Produktionsfreigabe und Abnahme des Zielsystems bleiben bei den Verantwortlichen.
