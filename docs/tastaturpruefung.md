# Tabellenbearbeitung per Tastatur (#135)

Prüfung vom 14.12.2026 für FA-554, FA-706, FA-708 und PR-14. Chrome unter Windows,
718 × 768 Pixel, ControllerView in React StrictMode. Playwright steuerte die Bedienung
ausschliesslich über Tastendrücke. Eine lokale Testseite lieferte synthetische API-Antworten
und löste Aktualisierungen aus. Die folgenden Schritte lassen sich mit einem Testcontroller
mit Schreibrechten und vier AV-Objekten am selben Gerät wiederholen.

## Ablauf und beobachtete Ergebnisse

1. Mit Tab zu «Objekte filtern», den gemeinsamen Gerätenamen eingeben und sofort Enter drücken.
   Nach der Suche hat AV01 den Fokus. Mit Bearbeitungsrecht führen vier Tab-Schritte über die Auswahlfelder zu AV03. Enter öffnet AV03 im Feld «Text fix».
   Mit Umschalt+Tab zurück in die Suche und erneut Enter fokussiert AV01 auch bei unverändertem
   Suchbegriff. AV03 wieder öffnen.
2. Mit Strg+A den Text ersetzen. Die Statusregion meldet ein geändertes Feld.
   Bei einer Aktualisierung der Abfrage bleibt der Fokus im Feld. Zweimal Tab führt zur
   Meldeklasse. Der blaue Fokusrahmen ist auch neben der Entwurfsmarkierung erkennbar.
3. 999 eingeben und Strg+S drücken. Der Fehler steht direkt am Feld, der Fokus bleibt dort.
   Mit Strg+A auf 98 korrigieren und Strg+S drücken. Die Test-API erhält beide Werte.
   Der Entwurfsstatus meldet keine offenen Änderungen. Esc führt zum Treffer AV03.
4. Mit Umschalt+Tab zu «Alle 4 bearbeiten», Enter, mit Tab zu «Abbrechen» und Enter.
   Der Fokus kehrt zum Dialogauslöser zurück.
5. AV03 ändern, vor dem Speichern Esc drücken. Unter «Offene Entwürfe» ins Feld tabben und
   Strg+S drücken. Nach Wegfall der Zeile erhält «Alle speichern» den Fokus.

## Simulierte Änderungen durch eine zweite Person

- Während der Eingabe bei unverändertem Wert eine Fremdsperre einspielen. Der Fokus wechselt
  zum Sperrhinweis. Nach Freigabe ist der Gerätebereich fokussiert. Esc führt zurück zu AV03.
- Mit eigenem Entwurf einen abweichenden Serverwert einspielen. Der Fokus wechselt zu
  «Meins behalten». Enter führt zurück ins bearbeitete Feld.

Alle aufgeführten Abläufe bestanden. Die Prüfung erfasst DOM-Fokus und Meldungstexte.
Sprachausgabe mit Screenreader, echte Mehrbenutzerverbindungen und die fachliche
Pilotabnahme bleiben separat zu prüfen.

## Teilmenge bearbeiten (#131, FA-514)

Chrome mit synthetischen Daten, 14.12.2026, vier AV-Objekte im selben Filter.
Die Auswahl gilt jeweils auf der aktuellen Seite.

1. AV02 mit der Maus markieren und mit Umschalt + Klick auf AV03 erweitern.
   Die Anzeige meldet «2 von 4 ausgewählt». «Auswahl bearbeiten» öffnen und
   «GMS sichtbar» auf «Nein» stellen. Die Vorschau zeigt Feld, Zielwert und Umfang.
2. Mit «Für 2 Objekte setzen» bestätigen. Der Browser sendet nur die IDs und
   Versionen von AV02 und AV03. Die Testseite meldet danach die Versionen 1, 2, 2, 1.
3. Am Auswahlfeld von AV02 die Leertaste drücken, zweimal Tab und Umschalt + Leertaste.
   Beide Objekte sind markiert. Ein simuliertes Live-Update von AV03 sperrt die
   Aktion bis zum Löschen der Auswahl.
4. Ohne Auswahl «Alle 4 bearbeiten» öffnen. Während der Dialog offen ist, die
   Version eines Objekts ändern. Die Anwendung verweigert die Bestätigung trotz
   unveränderter Trefferzahl und fordert zur erneuten Prüfung auf.

Die Browserprüfung verwendet simulierte Antworten. Die API-Tests prüfen getrennt
die Datenbankänderungen sowie fehlende Rechte, Sperren und Versionskonflikte.
