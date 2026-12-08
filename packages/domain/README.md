# @infralink/domain

Fachlogik von InfraLink als reine Funktionen: Namensschema, Prüfregeln PR-01 bis PR-21, Nummernvorschläge.
Frontend und Backend nutzen dieses Paket gemeinsam (ADR 0002).

Regeln:

- Keine Abhängigkeit zu React, NestJS, Drizzle oder anderen Paketen des Monorepos.
- Erwartbare Fehler als `Result`, keine geworfenen Exceptions.
- Tests mit dem Referenzprojekt 228 1111 00.
