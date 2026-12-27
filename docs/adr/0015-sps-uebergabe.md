# 0015 · Herstellerneutrale SPS-Übergabe

Angenommen für FA-818 und T-25. Ergänzt ADR 0002, 0005, 0013 und 0014.

## Identität und Zeitpunkt

Ein Übergabestand hält die Daten des offenen Projekts für einen Controller einschliesslich seiner MS/TP-Geräte fest. Ein berechtigtes Projektmitglied kann im bearbeitbaren Arbeitsstand eine benannte Prüfausgabe festhalten. Der Server prüft vor dem Speichern alle Quellen erneut gegen den angezeigten Stand. Bei Freigabe oder Abnahme legt InfraLink im selben Vorgang wie die benannte SPS-Revision die zugehörige Übergabe an. Ein manueller Prüfstand ändert keinen SPS-Status. Keine nachträgliche Anreicherung früherer Revisionen mit aktuellen Daten.

Gemäss FA-303 bleiben die zur SPS-Revision gehörenden Unterlagen für die Bauherrschaft am Controller abrufbar, auch wenn das Projekt abgeschlossen, die Zuordnung entfernt oder ein Folgeprojekt eröffnet wurde. Die Rolle am Folgeprojekt verleiht keinen Zugriff auf die internen Planfragen des früheren Projekts. Die vorhandene Revisionsansicht der globalen Objektliste bleibt von der zusätzlichen Projektablage getrennt. Fehlt bei einem zulässigen Statusübergang ein offenes Projekt, gehört die Ausgabe allein zur SPS-Revision. Sie umfasst ausschliesslich Daten des Controllers. Es gibt dabei keine Zuordnung zu einem fiktiven Projekt. Die manuelle Prüfausgabe erfordert weiterhin ein offenes Projekt.

Für eine ältere SPS-Revision ohne gespeicherte Übergabe bleiben die bestehenden Revisionsausgaben verfügbar. Ohne damalige Modulbelegung oder damaligen Beschrieb darf der heutige Stand diese Lücken nicht verdecken. Die laufende Nummer der Übergabe und der Name der fachlichen SPS-Revision sind getrennte Angaben.

## Inhalt und Nachvollziehbarkeit

Massgebend sind die materialisierten Objekte und die tatsächlichen Angaben im Projekt. Eine Objektadresse ist keine Instanznummer. AP–AS enthält Stückzahlen für DO, AO, DI und AI. Eine bestätigte Kanalbelegung umfasst ein Objekt, den Typ und die laufende Nummer. Grosse durchgehend unbelegte Folgen dürfen mit erster und letzter Nummer sowie der exakten Anzahl geführt werden. Jeder belegte Anschluss bleibt einzeln erhalten. Signalart und elektrische Angaben aus einem Plan bleiben mit ihrer Herkunft getrennt. Alarmgrenzen aus AN werden nur bei ausdrücklicher Angabe gelesen. Weder die Grösse in BA noch die Alarmgrenze ist ein nachgewiesener Messbereich.

Die Vorschau überträgt maximal 40 Zeilen des gewählten Blatts. Die vollständigen Zeilen werden für die Datei abgerufen. Die Ausgabedaten werden nach jedem neuen Abruf gegen den Stand der Vorschau geprüft. Ein Widerspruch der Einheiten in AN und am Objekt bedeutet eine offene Klärung. Der Originaltext bleibt erhalten.

Die Arbeitsmappe und das Paket mit CSV-Dateien verwenden dieselben gespeicherten Zeilen. Der Vergleich bezieht sich auf stabile Identitäten. Er trennt Hinzufügen, Entfernen und Änderungen je Feld. Unbekannte Informationen bleiben als offen erkennbar. Die Berechtigung wird vor jedem Abruf erneut geprüft. Frühere Fassungen und ihre Differenzen unterliegen dem Historierecht.

Es gibt keine Änderung am B5-Export, an den EDE-Prüfdateien oder an der verbindlichen Benennung. Die Dateien sind für die fachliche Weitergabe bestimmt. Es erfolgt keine Verbindung zu einer Steuerung und keine Bestätigung einer Herstellerschnittstelle.
