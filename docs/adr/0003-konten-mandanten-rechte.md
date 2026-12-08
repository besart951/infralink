# ADR 0003: Konten, Mandanten und Rechte

- Status: angenommen
- Datum: 2026-12-08
- Bezug: Pflichtenheft 2.3, 7.2, FA-101 bis FA-105; ADR 0001 Abschnitt 3

## Kontext

ADR 0001 legt Better Auth für die Anmeldung fest und lässt Rollen und Rechte bei InfraLink. Offen war, wie Konten, Mandanten und Firmen zusammenhängen. Geklärt am 8.12.2026:

- Ein Konto (eine E-Mail-Adresse) kann bei mehreren Mandanten mitarbeiten; nach der Anmeldung wählt die Person den Mandanten.
- Anmelden kann sich nur, wer eingeladen wurde, auch per Entra ID.
- Sitzungen laufen nach 7 Tagen Inaktivität ab.
- Mandanten-Admin und Bauherr/MTE gelten für alle Projekte; Planer, Unternehmer und Lesezugriff pro Projekt.

## Entscheid

**Konten sind mandantenübergreifend.** Die Tabellen von Better Auth (`auth_user`, `auth_session`, `auth_account`, `auth_verification`) haben keine `tenant_id` und keine Row Level Security. Sie enthalten nur die Identität.

**Mitgliedschaft pro Mandant.** `tenant_member` verbindet ein Konto mit genau einer Firma des Mandanten und einem Admin-Flag. Die Rolle folgt aus Firmentyp und Admin-Flag (`memberRole` in `packages/domain`). `project_member` weist Planer, Unternehmer und Lesezugriff einem Projekt zu (`edit` oder `read-only`). Beide Tabellen sind mandantengetrennt wie alle Fachtabellen.

**Mandant pro Anfrage.** Der Client sendet den gewählten Mandanten im Header `X-Tenant-Id`. Der Server prüft bei jeder Anfrage über die Funktion `user_tenants(konto)`, dass das Konto aus der Sitzung Mitglied ist, und setzt erst dann die Mandanten-ID für RLS. `user_tenants` läuft als Eigentümerin, weil die Mitgliedschaften sonst ohne gesetzten Mandanten unsichtbar wären; sie liefert nur die Zeilen des übergebenen Kontos.

**Nur eingeladene Konten.** Einladen legt das Konto an, falls es die E-Mail-Adresse noch nicht gibt, und die Mitgliedschaft. Magic Link und Entra ID haben `disableSignUp`; ein unbekanntes Konto kann sich nicht selbst registrieren. Entra ID verknüpft sich über die E-Mail-Adresse mit dem eingeladenen Konto (`trustedProviders: ["microsoft"]`). Das ist nur sicher, weil die Anwendung auf den Entra-Mandanten der FZAG beschränkt ist (`MICROSOFT_TENANT_ID`, nie `common`).

**Sitzung.** `expiresIn` 7 Tage, `updateAge` 1 Tag: aktive Sitzungen verlängern sich, inaktive laufen nach 7 Tagen ab. Kein Cookie-Cache, damit ein Entzug sofort wirkt.

**Rechte.** Die reinen Funktionen in `packages/domain/src/access.ts` entscheiden; Guards und Services rufen sie auf. Die Oberfläche blendet nur aus, was der Server ohnehin verweigert.

## Folgen

- Better Auth greift über den Drizzle-Adapter mit der Anwendungsrolle auf seine Tabellen zu. Die Anwendung kann damit alle Konten lesen; Konten enthalten nur Name und E-Mail-Adresse (DSG, Kapitel 7.2).
- Ein Konto zu löschen entfernt seine Mitgliedschaften in allen Mandanten; das Audit-Log bleibt.
- Der Metatest für RLS nimmt die `auth_*`-Tabellen ausdrücklich aus.
