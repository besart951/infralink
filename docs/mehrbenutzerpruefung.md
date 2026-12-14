# Drei Sitzungen am selben Controller (#141)

Prüfstand vom 14.12.2026 für T-13 bis T-15, FA-706 bis FA-708 und NFA-106.
Chrome unter Windows mit drei getrennten Browserkontexten, regulärem React-Frontend,
NestJS, WebSockets und einer temporären PostgreSQL-Datenbank. Die Konten wurden über
den Testaufbau mit Magic Link angemeldet. Keine nachgebildeten API-Antworten und
keine vorgezogene Datenbankzeit.

## Aufbau zum Nachstellen

Die [API-Integrationstests](../apps/api/tests/realtime/realtime.test.ts) beschreiben
den synthetischen Datenstand. In einer isolierten Testumgebung drei Benutzer desselben
Mandanten anmelden. A hat die Bauherrenrolle. B ist Planer mit Bearbeitungsrecht im
Projekt. C ist Planer ohne Zugriff auf dieses Projekt. In allen Sitzungen denselben
Controller BAA unter 228 / 1111 00 aufrufen. A und B öffnen R03Vtl14, Objekt AO01.
Bei C die leere Struktur, den direkten Detailabruf und die Nachrichten der Verbindung
während des **gesamten** Laufs prüfen. Allgemeine Katalogereignisse sind zulässig.

## T-13 · Sperre und Freigabe

1. In A «Text fix» fokussieren. Die Zeit bis zum sichtbaren Sperrhinweis in B messen,
   beginnend mit dem Fokusereignis in A. Name prüfen. In B darf es kein Eingabefeld
   am gesperrten Gerät geben. Ein gültiger PUT mit aktueller Version aus B muss mit
   HTTP 423 und `LOCKED` abgewiesen werden.
2. Ohne Änderung in die Suche wechseln. B kann wieder eingeben. Bei einem sehr
   schnellen Fokuswechsel darf eine verspätete Sperrbestätigung das Gerät nicht
   blockieren. Mit offenem Entwurf bleibt die Sperre beim Verlassen erhalten.
3. In B einen Entwurf anlegen und zwei Minuten weder tippen noch klicken.
   Die Freigabe in A abwarten. Die Oberfläche fragt am gemeldeten Ablaufzeitpunkt
   beim Server nach. Nur der Server entscheidet, ob ein Heartbeat verlängert hat.

## T-14 · Sichtbarkeit und Wiederverbindung

A benennt die Gruppe um. B sieht den neuen Namen ohne Neuladen. Danach die
Live-Verbindung von B schliessen und die Gruppe während der Unterbrechung nochmals
umbenennen. B muss nach Wiederverbindung den neuen Stand nachholen. Bei Änderungen
an AO01 zusätzlich die aktualisierte Description kontrollieren. C darf weder
Projektinhalte laden noch projektspezifische Ereignisse oder Präsenz erhalten.

## T-15 · Konflikt

B lässt einen Entwurf in «Text fix» offen. Nach Ablauf der Sperre ändert und speichert
A dasselbe Feld. In B müssen eigener und neuer Wert sichtbar sein. «Alle speichern»
muss vor einer Auswahl anhalten. Beide Wege getrennt durchspielen.

- «Neuen übernehmen» entfernt den eigenen Wert. Danach in B erneut bearbeiten und
  speichern. Der zuvor akzeptierte Stand darf keinen weiteren Versionskonflikt auslösen.
- «Meins behalten» und «Alle speichern» schreibt den eigenen Wert. In A den neuen
  Text und die daraus gebildete Description ohne Neuladen kontrollieren.

## Beobachtungen

| Fall | Ergebnis im lokalen Browserlauf |
| --- | --- |
| T-13 Sperre | Zwischen Fokus in A und Einfügen des sichtbaren Sperrhinweises in B lagen 181 ms. Die Eingabe wurde durch die Leseansicht ersetzt. PUT von B ergab HTTP 423 mit `LOCKED`. |
| T-13 Fokuswechsel | Sowohl sofortiges Verlassen als auch Zuklappen vor der Bestätigung gaben die Sperre wieder frei. Die abgefragte Geräteliste meldete keinen Besitzer. |
| T-13 Ablauf | Vor der Änderung erschien die Freigabe in A erst nach 134,7 s. Mit erneuter Serverabfrage nach rund 120,0 s in zwei Läufen. Gemessen ab sichtbarer Sperre der Gegenseite bei inaktivem Entwurf von B. |
| T-14 Sichtbarkeit | Gruppenänderung per API in A erschien in B. Eine weitere Änderung während der getrennten WebSocket-Verbindung wurde nach dem zweiten `ready` sichtbar. Der Entwurf blieb erhalten. C erhielt nur `ready`, keinen Projektinhalt und beim direkten Geräteabruf HTTP 404. |
| T-15 Serverwert | Vor der Korrektur lieferte die nächste Änderung nach «Neuen übernehmen» HTTP 409. Danach stimmte der angenommene Text und die nächste Änderung ergab HTTP 200. Auch nach Verbindungsunterbruch geprüft. |
| T-15 Eigener Wert | Vor der Wahl blieb der Serverwert erhalten. «Meins behalten» und Speichern ergab HTTP 200. A zeigte den Text von B. Die erneut gelesene Description enthielt den Text von B. |
| Eingabe während des Speicherns | Ersten PUT im Browser verzögert, weitergetippt und freigegeben. Erster Stand auf dem Server, zweiter Stand im Eingabefeld. Nach erneutem Speichern stand der zweite Wert auf dem Server. Beide Antworten HTTP 200. |

Die Zeit bis zur Sperranzeige wurde über Fokusereignis und DOM-Änderung in den
Browserkontexten gemessen. Sie ist ein lokaler Einzelwert. Die reale Latenz im
Pilotnetz ist offen.

### Automatisierte Gegenprüfung

```sh
vp test apps/api/tests/realtime/realtime.test.ts
vp test apps/web/src/realtime apps/web/src/api/device-queries.test.ts apps/web/src/pages/controller/DeviceList.test.tsx
```

Die automatisierten Tests prüfen API und Oberfläche getrennt. Den gemeinsamen
Browserlauf nach den Schritten oben wiederholen. Im API-Test wird der Ablauf der
Sperre für kurze Laufzeiten vorgezogen.
