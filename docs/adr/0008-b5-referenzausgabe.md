# ADR 0008 – B5-Referenzausgabe

Der Vergleich T-03 trennt die historische Excel-Darstellung von fachlich berechneten Werten (6.4, ADR 0005, ADR 0007). Sonst würden zum Beispiel veraltete Ergebnisse aus M oder AO als aktuelle Prüfung erscheinen.

Beim Erstimport eines Controllerblatts speichern wir unter RLS die Reihenfolge, ausgewählte Abweichungen, Stempel und Herkunft in der Importtransaktion. Ein Fremdschlüssel bindet die Daten an Mandant und Controller. Die Quelldatei, Makros und Formeln werden nicht gespeichert. Der bestehende Import-Event umfasst die Referenz. Ein späterer Abgleich überschreibt die Herkunft nicht.

Nur der separate Auftrag für einen lesbaren Schrank nutzt diese Daten. Er erstellt die Zeilen aus dem aktuellen Exportmodell. Abweichungen sind an den Stand der jeweiligen Zeile gebunden. Bei geänderter Struktur gilt die aktuelle Gruppierung, bei geänderten Objekten die aktuelle Berechnung. Ein erstes Blatt erläutert die Herkunft und dokumentiert ungeklärte Identitäten. Der normale Export bleibt reproduzierbar und frei von historischen Überschreibungen.
