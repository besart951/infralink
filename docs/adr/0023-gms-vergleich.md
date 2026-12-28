# 0023 · GMS-Rückvergleich am freigegebenen EDE-Prüfstand

**Status** Angenommen für FA-825 und T-34, [#143](https://github.com/besart951/infralink/issues/143).

## Ausgangslage

Die Anzahl der Objekte erkennt weder einen falschen Einheitenbezug noch eine vertauschte Folge von Zuständen. Der Arbeitsstand kann sich seit der Freigabe verändert haben. Ein GMS-Auszug darf keine B5- oder SPS-Daten ändern.

## Entscheid

- Die Zuordnung zum unveränderlichen Stand aus ADR 0022 erfordert die Freigabe derselben Lieferung. Nur Bauherr/MTE darf den GMS-Vergleich öffnen, ausführen und protokollieren.
- Die gemeinsame Fachlogik prüft den vollständigen Sollstand und den unabhängigen Ist-Auszug. Die Kommandozeile zeigt weiter die anonymisierten Summen für AAA. Der Browser zeigt die betroffenen Zeilen bis zum Schliessen oder Wechsel der Datei.
- Für die nächste Seite der Vorschau prüft die Anwendung die gewählte Datei erneut. Pro Seite werden höchstens 50 betroffene Objekte übertragen. Eine Störung beim Übertragen erhält den Entwurf im Tab. Ein neuer Vergleich im selben Stand verlangt eine erneute Vorschau und Bestätigung.
- Die Vorschau berechtigt nicht selbst zur Speicherung. Der Server liest bei der Bestätigung dieselbe Datei erneut und vergleicht ihre Prüfsumme, den freigegebenen Stand, das Konto und die letzte Laufnummer. Er berechnet das Ergebnis selbst.
- Das unveränderliche Protokoll enthält Summen, die Zuordnung zur Freigabe, beide Prüfsummen und einen geschützten Verweis als Kennung. Fremde Namen und Zustandstexte aus dem Auszug verbleiben nur in der Vorschau. Der Eintrag erzeugt ein gemeinsames Live-Ereignis ohne Nachweisdaten, ausschliesslich für die Bauherrschaft (`owner`, auch ohne Administrationsrecht).
- Ein neuer Lauf bewahrt auch fehlgeschlagene Vorgänger. Die lokale Probe bleibt von einem Integratornachweis unterscheidbar. Eine automatische Abnahme des Zielsystems ist ausgeschlossen.

## Folgen

Der vollständige Mandantenexport enthält den Instanzabgleich, die EDE-Lieferungen mit dem Archiv in Base64, die Freigaben und die GMS-Protokolle. Er enthält keine GMS-Rohdateien.

Für die spätere Detailanalyse ist der Auszug bei der zuständigen Fachstelle über den Nachweisverweis wieder zu beschaffen. Die Prüfsummen erlauben den Abgleich. Die Vollständigkeit der Quelle und die tatsächliche Durchführung des Imports sind extern zu belegen.
