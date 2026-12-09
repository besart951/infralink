# ADR 0004: Echtzeit – Protokoll, Sichtbarkeit, Sperre und Präsenz

- Status: angenommen
- Datum: 2026-12-09
- Bezug: Pflichtenheft 7.4, FA-706, FA-707, FA-708, NFA-106, T-13 bis T-15; ADR 0001 Abschnitt 5; ADR 0002 Abschnitte 3 und 4

## Kontext

ADR 0001 legt WebSocket, Outbox mit `LISTEN/NOTIFY` und die Sperre pro Feldgerät fest. Für die Umsetzung (M8) offen waren:

- wie der Server entscheidet, wer ein Ereignis sehen darf (T-14), ohne bei jedem Ereignis die Struktur nachzuschlagen;
- wie die Live-Verbindung angemeldet wird und welche Nachrichten sie kennt;
- wie die Sperre über mehrere App-Instanzen gilt und abläuft;
- woher die Präsenz kommt, wenn Benutzer an verschiedenen Instanzen hängen.

## Entscheid

**Sichtbarkeit steht im Ereignis.** `domain_event` hat die Spalten `visibility` und `visibility_id`. Wer das Ereignis schreibt, gibt an, wer es sehen darf (`Visibility` in `packages/domain/src/realtime.ts`):

| Art | Wer erhält es | Beispiele |
| --- | --- | --- |
| `tenant` | alle Mitglieder des Mandanten | Kataloge, B4, IWS-Codes, Import der Anlagendatenbank |
| `admins` | Mandanten-Admins (Admins des Bauherrn, ADR 0003) | Mandant, Firmen, Mitglieder |
| `building-group` | Bauherr und wer einen Schaltschrank der Gruppe über ein Projekt sieht | Gebäudegruppe |
| `cabinet` | Bauherr und wer den Schaltschrank über ein Projekt sieht | Schaltschrank, Anlage, Raum, Controller, MS/TP-Gerät, Feldgerät, BACnet-Objekt, Sperre |
| `project` | Bauherr und Projektmitglieder | Projekt, Projektmitglieder |

`recordChange` verlangt die Sichtbarkeit; der Compiler findet jede Stelle, die sie vergisst. Fehlt die ID (Datenfehler), erhalten nur Admins das Ereignis. Das Ereignis selbst enthält nur IDs, Felder und Version; Inhalte holt der Client über die REST-API mit voller Rechteprüfung. Die Live-Verbindung bleibt Anzeige.

**Sichtbereich pro Verbindung.** Beim Verbinden bestimmt der Server die Projekte, Schaltschränke und Gebäudegruppen des Kontos (`RealtimeRepository.viewerScope`). Nach Ereignissen zu Projekten, Projektmitgliedern, Mitgliedern oder Firmen bestimmt er ihn neu; ist die Mitgliedschaft weg, schliesst er die Verbindung.

**Anmeldung.** Die Verbindung geht an `/realtime?tenant=<id>` auf dem HTTP-Server der API. Der Server prüft beim Upgrade:

1. `Origin` ist die eigene Oberfläche (Schutz gegen Cross-Site WebSocket Hijacking, das Sitzungs-Cookie würde sonst mitgeschickt);
2. die Sitzung von Better Auth (`getSession` mit den Cookies);
3. die Mitgliedschaft im Mandanten wie `TenantGuard`.

Sonst antwortet er mit 403, 401 oder 400. Umgesetzt mit `ws` direkt am HTTP-Server statt `@nestjs/websockets`, weil die Anmeldung vor dem Upgrade laufen muss und das Gateway nur eine Klasse ist (`RealtimeHub`).

**Nachrichten.** Gemeinsam typisiert in `packages/domain/src/realtime.ts`, eingehend mit Zod geprüft:

- Client: `resume` (letzter Stand), `view` (offener Controller und Feldgerät), `lock`, `heartbeat`, `unlock`
- Server: `ready` (aktueller Stand), `event`, `reset` (Lücke zu gross, neu laden), `lock-result`, `presence`, `error`

Ein Stand ist «Transaktions-ID:Nummer» (siehe Verteilung). Nachrichten sind höchstens 16 KB gross, pro Verbindung gilt ein einfacher Token-Bucket (40 Nachrichten, 20 pro Sekunde), und nachgeholt wird höchstens einmal pro Verbindung. Die Sitzung prüft der Server rund jede Minute erneut; nach Abmelden oder Ablauf schliesst er die Verbindung.

**Verteilung.** Jede Instanz hört auf `domain_event`. Ein NOTIFY ist nur der Anstoss: die Instanz liest mit `eventsSince` ab ihrem Stand pro Mandant. Geliefert werden nur Ereignisse aus Transaktionen, deren ID unter `pg_snapshot_xmin` liegt (alle älteren Transaktionen sind beendet), sortiert nach (Transaktions-ID, Nummer). Nach der Nummer allein zu sortieren wäre falsch: eine noch laufende Transaktion mit höherer ID kann eine kleinere Nummer haben und würde übersprungen. Jede später sichtbare Transaktion hat eine ID ab `xmin` und liegt damit hinter allem Gelieferten. Bricht `LISTEN` ab, verbindet die Instanz neu und liest nach. Nachholen nach einem Unterbruch: höchstens 2000 Ereignisse, sonst `reset`. Bei der ersten Verbindung lädt der Client die aktiven Abfragen einmal neu, damit nichts zwischen Seitenaufbau und Verbindung fehlt.

Grenze: `xmin` gilt für den ganzen Cluster. Eine lange schreibende Transaktion (z. B. Import der Anlagendatenbank) hält die Verteilung aller Ereignisse bis zu ihrem Ende an; die Instanz fragt in dieser Zeit mit wachsendem Abstand (bis 2 s) nach. Lange Transaktionen sind deshalb zu vermeiden; sie verzögern Live-Updates, verlieren aber keine.

**Sperre.** Tabelle `field_device_lock`, eine Zeile pro Feldgerät mit Konto, Verbindung und Ablaufzeit; Zeiten rechnet die Datenbank. Setzen per `INSERT … ON CONFLICT DO UPDATE … WHERE abgelaufen oder eigenes Konto`. Sperren darf nur, wer das Gerät bearbeiten darf; wer nur liest, blockiert niemanden. Ein zweiter Tab desselben Kontos teilt die Sperre; sie bleibt an der Verbindung des ersten Tabs, und schliesst dieser, holt der zweite sie beim nächsten Heartbeat neu. Heartbeat verlängert um 2 Minuten. Freigabe bei `unlock`, Verbindungsende und Ablauf; jede Instanz räumt alle 15 Sekunden die abgelaufenen Sperren ihrer verbundenen Mandanten auf. Sperren erzeugen Live-Ereignisse (`field_device_lock`), aber keinen Eintrag im Audit-Log.

Verlassen des Geräts gibt die Sperre frei, ausser das Gerät hat noch ungespeicherte Änderungen im Entwurf (FA-554): dann bleibt sie, bis gespeichert oder verworfen wird oder sie nach 2 Minuten ohne Aktivität abläuft. Sonst könnte jemand anderes das Gerät sperren, während der eigene Entwurf auf «Alle speichern» wartet.

Schreibzugriffe auf ein Feldgerät oder seine Objekte (Speichern, Löschen, Vorlagen-Update, Massenänderung) prüfen in derselben Transaktion, ob ein **anderes** Konto eine gültige Sperre hält, und antworten dann mit 423 `LOCKED`. Ohne Sperre darf gespeichert werden; so bleibt die REST-API ohne WebSocket nutzbar (Pflichtenheft 7.6), und die optimistische Sperre (`version`) schützt weiterhin.

Ausnahme: Umbenennungen der Object Names durch Änderungen an IWS-Code, Schaltschrank oder Anlage (FA-204) prüfen keine Sperren. Sie betreffen viele Geräte auf einmal, kommen vom Bauherrn und heben die Version jedes Objekts; ein offener Entwurf sieht danach einen Konflikt (FA-708).

**Präsenz.** Tabelle `presence`, eine Zeile pro Verbindung mit Controller und Feldgerät. Änderungen meldet ein eigener Kanal `presence` per `pg_notify` (nicht über die Outbox, weil flüchtig); jede Instanz schickt die Liste an ihre Verbindungen am selben Controller. Zeilen ohne Lebenszeichen seit 2 Minuten gelten als weg.

## Folgen

- Neue schreibende Stellen müssen ihre Sichtbarkeit angeben; das ist gewollt und fällt beim Kompilieren auf.
- Ein Ereignis mit Sichtbarkeit `tenant` erreicht auch Konten ohne Projektzugriff. Es enthält nur IDs und Zahlen; die Inhalte liefert die API nur Berechtigten.
- Präsenz und Sperre funktionieren mit mehreren Instanzen, weil beide in PostgreSQL liegen.
- Die Instanz muss die Datenbank für `LISTEN` direkt erreichen (kein Transaktions-Pooler wie PgBouncer im Transaktionsmodus vor dieser Verbindung).
