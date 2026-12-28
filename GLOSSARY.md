# InfraLink

Begriffe für den Weg vom Prinzipschema zur geprüften GA-Objektliste. Das [Glossar im Pflichtenheft](docs/pflichtenheft.md#91-glossar) erklärt die bestehenden Kürzel.

## Prinzipschema

**Planungsstand** ist die im Projekt gespeicherte Bearbeitung eines Prinzipschemas. Sie kann vor der Vergabe von Anlage und SPS beginnen.

**Planposition** ist ein im Prinzipschema erkanntes oder manuell markiertes mögliches Feldgerät. Die Fundstelle bleibt auch nach einer Korrektur nachvollziehbar.

**Planraum** ist ein Bereich mit der Bezeichnung aus der Zeichnung und gegebenenfalls eigenen Luftmengen. Ein Planraum kann ohne Regler belüftet werden.

**Regelzone** fasst gemeinsam geregelte **Planpositionen** zusammen. Die Zuordnung ist ein Vorschlag, den die Planung anpassen kann. Sie vergibt kein Raum- oder Zonenkürzel der Anlage.

**Plan-BMK** bezeichnet eine **Planposition** im Schema. Eine bestätigte Betriebsmittelkennzeichnung am Feldgerät hat einen eigenen fachlichen Stand.

**I/O-Schätzung** ist die manuelle Vorbilanz einer **Planposition**. Ein unbekannter Bedarf bleibt offen. Die bestätigte Hardwarebilanz zählt die gespeicherten BACnet-Objekte nach ihren HW-Angaben.

**Übernahme** verknüpft eine **Planposition** ausdrücklich mit einem vorhandenen Feldgerät oder erzeugt dazu ein neues Feldgerät aus einer freigegebenen Vorlage.

**Planreihe** fasst die aufeinanderfolgenden Lieferungen eines Prinzipschemas in einem Projekt zusammen.

**Planrevision** ist eine einzelne Lieferung mit eigenem Index und PDF. Bearbeitungsschritte ihres Planungsstands ändern den Index nicht.

**Aktivierung** macht die geprüfte Planrevision zum aktuellen Arbeitsstand. Der Vorgänger bleibt mit dem damaligen Gerätestand archiviert. Die technische Abnahme eines Controllers ist davon unabhängig.

**Klärfall** ist eine offene fachliche Frage, etwa eine fehlende Planposition. Eine bewusste Zurückstellung lässt sie auch nach der Aktivierung sichtbar.

**Fundstelle** bezeichnet eine Position auf einer bestimmten Planseite. Mehrere Fundstellen können dasselbe bestätigte Feldgerät zeigen.

**Beschriftungsprofil** ist eine freigegebene Regel für eine zusätzliche Anzeige an einem Feldgerät. Es benennt Zweck, Geltungsbereich, Teile und die massgebende Quelle mit ihrem Stand. Der offizielle Gerätename bleibt erhalten.

**Hardwarepunkt** ist eine einzelne geforderte Verbindung eines BACnet-Objekts. Der Typ und die laufende Nummer innerhalb des Typs unterscheiden beispielsweise DI 1, DI 2 und DI 3 desselben Objekts.

**Kanal** ist ein Anschluss mit einem festgelegten Typ an einem bestimmten Modul der SPS. Jeder Kanal kann frei, für Reserve vorgesehen oder mit einem **Hardwarepunkt** belegt sein.

## Funktionsbaustein und Funktionsbeschrieb

Ein **Funktionsbaustein** ist eine aus einer geprüften Fachquelle freigegebene Vorlage für Text, Parameter, Gerätebezüge und Prüfschritte. Der **Funktionsbeschrieb** verbindet die gewählten Fassungen in einem Projekt mit Texten, Werten und bestätigten Datenpunkten einer SPS. Ein offener Parameter ist keine Null. Ein Prüfschritt ist noch kein Prüfergebnis.

**SPS-Übergabe** (FA-818). Eine wiederholbare Zusammenstellung aus Projekt- und SPS-Daten. Ein Prüfstand erhält eine eigene Nummer. Der bei Freigabe und Abnahme erzeugte Stand trägt zusätzlich die zugehörige SPS-Revision. B5 und EDE bleiben eigenständige Ausgaben.

## Artikel und Materialauszug

Ein **Artikel** bezeichnet ein bestellbares Produkt durch Hersteller und Artikelnummer. Seine **Artikelfassung** hält Eigenschaften, zugelassenes Zubehör und Alternativen bei der Freigabe fest. Eine **Materialzuordnung** verbindet die gewählte Fassung mit einem konkreten Feldgerät, einem Modul oder einer noch unbestätigten Planposition. Freie Ergänzungen erfordern einen Vermerk.

Ein **Materialauszug** hält je Projekt die Zuordnungen und die daraus berechneten Mengen an einem benannten Stand fest. Die Mengenarten «geschätzt», «bestätigt» und «manuell» bleiben getrennt.

## Kalkulation und Offerte

Die **Preis- und Leistungsliste** ist eine firmeninterne Fassung mit Gültigkeit und Quellenangabe. Die **Kalkulation** friert die gewählten Preise, eigenen Ansätze, Mengen und den Rechenweg ein. Ein **Budget** ist die vereinfachte Kalkulation aus frei bezeichneten Beträgen. Eine **Offerte** umfasst nur die ausdrücklich zur Weitergabe an den Bauherrn bestätigte Verkaufssicht. Ein **Nachtrag** zeigt die Änderung gegenüber einer bereits freigegebenen Offerte derselben Firma und desselben Projekts.

## Vor-Ort-Prüfung

Ein **Prüfpunkt** ist ein einzeln beurteilbarer Eintrag einer gespeicherten SPS-Übergabe. Ein Feldgerät, sein BACnet-Objekt und jeder einzelne Anschluss sind getrennte Prüfpunkte.

Ein **Prüfprotokoll** gehört zu genau einer Übergabe. Jede Sammelspeicherung erhält eine fortlaufende **Prüfstandsnummer** innerhalb dieses Protokolls. Eine **Nachprüfung** ist ein weiterer Eintrag zum selben Prüfpunkt. Der damalige Befund bleibt im Verlauf sichtbar.

**Prüfkriterien** (FA-822) benennen eine gespeicherte SPS-Übergabe, die Fachquelle mit Stand und die je Prüfpunkt zu beurteilenden Prüfarten. Nur die Bauherrschaft kann eine Fassung freigeben.

Ein **Mangel** entsteht bei einem negativen oder blockierten Prüfpunkt oder aus einer manuellen Meldung. Seine Identität bleibt bei einer Nachprüfung erhalten. Eine **Restarbeit** bleibt auch nach der Abnahme offen. Ein begründeter **Bauherrenentscheid** zu einem wesentlichen Mangel erlaubt unter den freigegebenen Kriterien die Abnahme, ohne den Mangel zu schliessen.

Ein **Bestandsabgleich** (FA-823) vergleicht die BACnet-Objekte einer SPS einschliesslich MS/TP mit einem vom Bearbeiter bestätigten SPS- oder Engineering-Auszug. Die Device Instance bezeichnet die SPS. Die Objektinstanz ist eine Nummer innerhalb eines Objekttyps dieser SPS. Die Endung AI01 ist eine Objektadresse innerhalb des Feldgeräts. Die drei Angaben erfüllen unterschiedliche Aufgaben.

Eine **bestätigte Instanzzuordnung** belegt ein konkretes Objekt mit vollständigem Namen, Typ und Nummer auf der SPS. Eine frühere Zuordnung bleibt in der Historie erhalten, wenn sich der Name geändert hat. Eine lokale EDE-Prüfausgabe liefert keinen solchen Beleg.

Ein **EDE-Prüfstand** ist die von der Bauherrschaft zur Übergabe freigegebene, nummerierte Lieferung einer SPS. Die unveränderte Lieferung kann auch nach weiteren Änderungen im Projekt mit dem GMS-Auszug verglichen werden. Ein **Formatvorschlag** benennt die konkrete, versionierte Ausprägung von EDE. Die Freigabe einer Lieferung enthält keine Zusage des Integrators zum Zielformat.

**GMS-Rückvergleich** · Der unabhängige Auszug aus dem Gebäudeleitsystem wird gegen den freigegebenen EDE-Prüfstand geprüft. Die Übereinstimmung der Felder ist ein Teil des Importtests. Der geschützte Nachweisverweis bezeichnet das Protokoll in der zugriffsgeschützten Ablage der Fachstelle.

**Pilotprotokoll** (FA-826) · Projektbezogener Auftrag mit einer unveränderlichen Folge von Einträgen zu Quellen, Verantwortlichkeiten, Konflikten und Rückfall. Lokaler Testlauf und echter Pilot sind verschiedene Aufträge. Die Kontrollkopie bleibt ausserhalb der Arbeitsdaten.

**Abnahmereife** (FA-827) · Bewertung der für einen Pilotauftrag erfassten Nachweise. Ein lokaler Nachtest kann eine technische Lücke schliessen. Die externe Abnahme und der Betriebsentscheid haben eigene Belege.
