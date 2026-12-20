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

## FA-554 und FA-708 während des Speicherns

Am 20.12.2026 erneut im gebauten Webclient mit lokaler API und PostgreSQL geprüft. Das Sperren der gesamten Liste während des PUT verhinderte das Weitertippen. Nach dem Eingrenzen der Sperre auf Geräteaktionen ersetzte die Konfliktanzeige das Eingabefeld kurzfristig. Der Entwurf merkt sich jetzt den gesendeten Stand bis zum Abgleich mit dem Server. Direkte Geräteaktionen, Verwerfen, Rückgängig und erneutes Speichern bleiben während des PUT gesperrt.

In BAA bei R03Vtl14, AV01 zuerst den Versand und im zweiten Durchlauf die Antwort nach dem Schreiben verzögert. In beiden Durchläufen vor der Antwort den ursprünglichen Text wieder eingetragen. Jeweils zweimal HTTP 200, kein Fokusverlust oder Austausch des Felds, keine Konfliktmeldung. Bis zum zweiten Speichern blieb der zurückgetippte Text als Änderung markiert. Danach war der Ursprungswert wieder gespeichert. Tests für Teilfehler und abgewiesene Änderungen ergänzen die [Browserprüfung](review-179/README.md).

## FA-706 und FA-708 im Gerätedialog

Am 20.12.2026 in zwei getrennten Chrome-Sitzungen mit der lokalen Pilotdatenbank geprüft. Die Testrollen nutzten denselben BAA-Controller im Entwurf. Die Spezifikation blieb unverändert.

- Bei geschlossenem Gerät «Spezifikation» öffnen und «Lieferant» fokussieren. Eine Sperre war in PostgreSQL sichtbar. Die Planung sah den Namen, die vier Objekte waren nur lesbar.
- Mit Escape schliessen. Der Fokus kehrte zum Spezifikationsknopf zurück. Die Planung konnte den Text von AV01 fokussieren. Die zweite Sitzung sah im Dialog bei 1366 × 768 den Namen der Planung, keine Eingabefelder und keinen Speicherknopf.
- Nach Verlassen der Zeile wurden die elf Felder im offenen Dialog wieder bearbeitbar. Beim Abbruch mit Rückfrage blieb der Testwert nach «Weiter bearbeiten» erhalten. Nach «Eingaben verwerfen» war die Sperre frei.
- Bei geöffneter Zeile sperrte auch «Eigenes Objekt» im Feld «Adresse». Die passive Zeile gab diese Sperre nicht frei. Nach dem Schliessen und Wechsel zur Suche waren keine Sperren mehr vorhanden.
- Bei 1920 × 1080 einen Text ändern, mit Tab zum Zustandstext wechseln und die Schaltflächen «Rückgängig» und «Wiederholen» benutzen. Solange die Zeile einen Entwurf hatte, verlangte der Dialog zuerst das Speichern oder Verwerfen. «Weiter bearbeiten» bewahrte die Änderung, «Alle Änderungen verwerfen» stellte den Ausgangswert wieder her.

## T-13 bis T-15 am 21.12.2026

Zwei getrennte Chrome-Profile mit der lokalen Pilotdatenbank und dem gebauten Frontend. Die Planung änderte den P-Text von AV01 an R03Vtl14 in BAA. In beiden Läufen blieb der Tab offen. Die Sperrfrist lief in Echtzeit ab.

| Messung | Meins behalten | Neuen übernehmen |
| --- | ---: | ---: |
| Fokus bis zur schreibgeschützten Anzeige im zweiten Profil | 242 ms | 295 ms |
| Fokus bis zur Freigabe nach Inaktivität | 120,216 s | 120,241 s |

Nach der Freigabe änderte die Bauherrschaft denselben Text. Bei der Planung erschien genau ein Konflikt. «Alle speichern» sendete vor der Entscheidung keine Änderung.

- «Meins behalten» liess den eigenen Entwurf stehen. Ein PUT mit der aktuellen Version erhielt HTTP 200. Das zweite Profil zeigte den Text ohne Neuladen an.
- «Neuen übernehmen» zeigte den neuen Wert der Bauherrschaft ohne PUT an. Die nächste Änderung der Planung stellte den Ausgangstext wieder her. Sie erhielt HTTP 200 und erschien ebenfalls im anderen Profil. In beiden Fällen blieben keine überholten Meldungen stehen.

Beim ersten Versuch wurde der reine Planungstext mit HTTP 403 abgewiesen. PostgreSQL lieferte die Schlüssel der unveränderten Spezifikation in einer anderen Reihenfolge. Der [Vergleich](../packages/domain/src/field-device.ts) wertet die Reihenfolge von Objektschlüsseln jetzt als unerheblich. Die Reihenfolge von Listen bleibt relevant. Der [API-Test](../apps/api/tests/devices/field-devices.test.ts) prüft die erlaubte Textänderung und die weiterhin geschützte Spezifikation.

Mit einem um 750 ms verzögerten Detailabruf blieb nach einer fremden Änderung der Fokus auf der zuletzt gewählten Schaltfläche. Zuvor aktivierte das nachgeladene Detail das bereits verlassene Eingabefeld und konnte das Gerät erneut sperren. Der [Komponententest](../apps/web/src/pages/controller/DeviceList.test.tsx) deckt Suche, Meldeklasse, BMK und Detailfelder ab.
