# ADR 0001 – Backend, Datenbank, Anmeldung, Hosting und Echtzeit

- Status: angenommen
- Datum: 2026-12-08
- Anforderungen: FA-101, FA-103, FA-554, FA-701, FA-706, FA-707, FA-708, NFA-101, NFA-102, NFA-106, Kapitel 7.2, 7.4, 7.5

## Kontext

Das Pflichtenheft legt das Frontend fest (React, TypeScript, Vite+). Offen waren Backend, Datenbank, Anmeldung und Hosting. Vorgaben des Auftraggebers:

- Backend ebenfalls TypeScript, mit sauberer Objektorientierung
- PostgreSQL
- Anmeldung ohne Kosten: keine Lizenz, keine Preise pro Benutzer, kein Dienst, der später beim Wachsen Geld verlangt
- Hosting auf einem VPS bei Infomaniak (Schweiz)
- Sperre pro Feldgerät inklusive BACnet-Objekte, die sich automatisch anfühlt
- Live-Updates aller Fachobjekte für alle Berechtigten

## Entscheid

### 1. Backend: TypeScript mit NestJS

- Modularer Monolith: ein Deploy, intern ein NestJS-Modul pro Fachbereich (Struktur, Projekte, Kataloge, Feldgeräte, Freigabe, Import/Export, Echtzeit).
- Klassen mit Dependency Injection für Services, Repositories und Controller. Fachobjekte setzen auf Komposition, nicht auf Vererbung (AGENTS.md).
- Die Fachlogik (Namensschema, Prüfregeln PR-01 bis PR-21, Nummernvorschläge) liegt als reine TypeScript-Funktionen in einem eigenen Paket. Frontend und Backend nutzen dasselbe Paket. Das Frontend prüft damit sofort, der Server prüft verbindlich.
- Erwartbare Fehler sind Discriminated-Union-Resultate; die HTTP-Schicht übersetzt sie in Statuscodes.
- Lange Aufträge (B5-Export und -Import, NFA-104/105) laufen als Hintergrundjobs mit Fortschritt.

### 2. Datenbank: PostgreSQL

- Jede mandantenbezogene Tabelle hat `tenant_id`. Der Server setzt den Filter in jeder Abfrage, und Row Level Security in PostgreSQL ist die zweite Sicherung (FA-101).
- BACnet-Objekte sind materialisiert (AGENTS.md). Indizes auf Controller, Feldgerät und Object Name decken NFA-102 ab.
- Jede änderbare Zeile hat eine Spalte `version`. Gespeichert wird nur, wenn die gelesene Version noch aktuell ist (optimistische Sperre). Das braucht es für FA-708 und für alles, was nicht unter der Feldgeräte-Sperre liegt, etwa Gebäudegruppen.
- Migrationen sind versioniert und laufen automatisch beim Deploy.

### 3. Anmeldung: Better Auth

Better Auth ist eine Open-Source-Bibliothek (MIT). Sie läuft in unserem Backend und speichert Benutzer und Sitzungen in unserer PostgreSQL.

- Microsoft Entra ID per OpenID Connect für die FZAG (FA-103)
- Magic Link per E-Mail für externe Planer und Unternehmer, versendet über SMTP (z. B. das Mailkonto bei Infomaniak)
- Sitzungen laufen nach Inaktivität ab (Kapitel 7.2)
- Rollen und Rechte führt InfraLink selbst (Kapitel 2.3); Better Auth liefert nur die Identität.
- Anbindung an NestJS über das von der Community gepflegte Paket `@thallesp/nestjs-better-auth`, das Better Auth in seiner Doku verlinkt. Es bleibt dünn gehalten: fällt es weg, ersetzen ein eigener Guard und ein eigener Controller es mit wenig Aufwand.
- Hono wurde als schlankere Alternative zu NestJS geprüft und verworfen: NestJS gibt dem modularen Monolithen feste Struktur (Module, DI, Guards, WebSocket-Gateways), was bei mehreren Entwicklern und Agents einheitlichen Code fördert.

Verworfene Alternativen:

| Option | Grund |
| --- | --- |
| Auth0, Clerk, Firebase Auth, Entra External ID | Preise pro aktivem Benutzer, Daten bei Dritten |
| Keycloak | kostenlos, aber eigener Java-Dienst mit hohem Betriebsaufwand für einen einzelnen VPS |
| Eigene Lösung | volle Sicherheitsverantwortung für Sitzungen, Tokens und OIDC ohne Mehrwert |

### 4. Hosting: Infomaniak VPS

- Start: ein VPS in der Schweiz mit Docker Compose: Reverse Proxy mit automatischem TLS (z. B. Caddy), App-Container, PostgreSQL-Container.
- Backups: täglicher Datenbank-Dump verschlüsselt in einen getrennten Infomaniak-Speicher; Wiederherstellung regelmässig getestet (RPO 24 h, RTO 8 h, Kapitel 7.2).
- Ausbau: PostgreSQL auf einen eigenen VPS, danach mehrere App-Instanzen hinter dem Reverse Proxy. Die App hält keinen Zustand im Speicher, der nicht auch in der Datenbank steht.
- Logs, Fehler und Antwortzeiten werden überwacht (Kapitel 7.5).

### 5. Echtzeit: WebSocket für Live-Updates und Sperre

Eine WebSocket-Verbindung pro Browser-Tab, angemeldet über die Sitzung von Better Auth. Der Server bleibt massgebend: die Verbindung zeigt nur an, jede Änderung geht über die normale API mit voller Prüfung.

**Live-Updates (FA-707)**

1. Jede schreibende Transaktion legt in derselben Transaktion ein Ereignis in die Tabelle `domain_event` (Outbox) mit fortlaufender Nummer, Mandant, Projekt, Entität, ID, Operation, neuer Version und geänderten Feldern.
2. Nach dem Commit meldet PostgreSQL das Ereignis per `LISTEN/NOTIFY` an alle App-Instanzen. Damit funktioniert es auch mit mehreren Instanzen, ohne zusätzlichen Dienst wie Redis.
3. Jede Instanz schickt das Ereignis nur an verbundene Benutzer, die das Objekt sehen dürfen (Mandant, Projekt, Rolle).
4. Der Client abonniert, was er gerade zeigt (Projekt, Explorer, offener Controller), und aktualisiert seinen Cache: kleine Änderungen direkt, grosse durch Neuladen der betroffenen Liste.
5. Massenänderungen sind ein einziges Ereignis mit Geltungsbereich, zum Beispiel «IWS-Code von Gebäudegruppe 228 geändert, Objektnamen neu gebildet». Die Clients laden dann den betroffenen Bereich neu, statt Tausende Einzelereignisse zu verarbeiten.
6. Nach einem Unterbruch meldet der Client seine letzte Ereignisnummer. Der Server liefert die verpassten Ereignisse aus der Outbox nach; ist die Lücke zu gross oder älter als die Aufbewahrung, lädt der Client die Ansicht neu.
7. Trifft ein Ereignis ein Feld, das der Benutzer im Entwurf hat (FA-554), markiert der Client einen Konflikt (FA-708).

**Sperre pro Feldgerät (FA-706)**

- Tabelle `field_device_lock` mit Feldgerät, Benutzer, Sitzung und Ablaufzeit. Ein Feldgerät hat höchstens eine Sperre; sie gilt auch für alle seine BACnet-Objekte.
- Fokus in ein Feld des Geräts oder eines Objekts schickt «sperren». Der Server setzt die Sperre atomar, wenn keine oder nur eine abgelaufene besteht, und meldet sie allen per Live-Update. Der Benutzer merkt davon nichts, ausser dass das Gerät bei anderen als gesperrt erscheint.
- Solange der Benutzer tippt oder klickt, verlängert ein Heartbeat die Sperre. Ohne Aktivität läuft sie nach 2 Minuten ab.
- Freigabe beim Wechsel auf ein anderes Gerät, beim Speichern ohne weitere offene Änderungen, beim Schliessen des Tabs (Verbindungsende) oder durch Ablauf.
- Bekommt jemand die Sperre nicht, zeigt der Client das Gerät nur lesend mit «wird bearbeitet von …».
- Jede schreibende API-Anfrage auf ein Feldgerät oder seine Objekte prüft in derselben Transaktion, ob die Sperre beim Anfragenden liegt.
- Läuft die eigene Sperre mit offenem Entwurf ab, bleibt der Entwurf erhalten. Beim Speichern versucht der Client, die Sperre neu zu holen; ist das Gerät inzwischen geändert, greift FA-708.

## Folgen

- Eine Sprache von der Datenbankabfrage bis zur Oberfläche; die Prüfregeln existieren nur einmal.
- Keine Lizenz- oder Nutzerkosten für Anmeldung und Echtzeit; die einzigen laufenden Kosten sind VPS, Speicher und Mail.
- Das Team betreibt Datenbank, Backups und Updates selbst. Das ist der Preis für Unabhängigkeit und Datenhaltung in der Schweiz.
- `LISTEN/NOTIFY` reicht für einige App-Instanzen. Wird es zum Engpass, lässt sich die Verteilung hinter derselben Schnittstelle durch einen Message Broker ersetzen.
- Die Outbox wächst; Ereignisse werden nach einer festen Frist gelöscht. Das Audit-Log (FA-704) ist davon getrennt und bleibt erhalten.

## Folgeentscheide

ORM, Aufbau des Monorepos und Aufbewahrung der Outbox sind in [ADR 0002](0002-monorepo-datenzugriff-api-frontend.md) festgelegt.
