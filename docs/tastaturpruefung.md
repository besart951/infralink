# Tabellenbearbeitung per Tastatur (#135)

Prüfung vom 14.12.2026 für FA-554, FA-706, FA-708 und PR-14. Chrome unter Windows,
718 × 768 Pixel, ControllerView in React StrictMode. Playwright steuerte die Bedienung
ausschliesslich über Tastendrücke. Eine lokale Testseite lieferte synthetische API-Antworten
und löste Aktualisierungen aus. Die folgenden Schritte lassen sich mit einem Testcontroller
mit Schreibrechten und vier AV-Objekten am selben Gerät wiederholen.

## Ablauf und beobachtete Ergebnisse

1. Mit Tab zu «Objekte filtern», den gemeinsamen Gerätenamen eingeben und sofort Enter drücken.
   Nach der Suche hat AV01 den Fokus. Zweimal Tab und Enter öffnen AV03 im Feld «Text fix».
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
