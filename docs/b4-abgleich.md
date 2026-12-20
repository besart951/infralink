# B4 in Spalte M – Entscheidungsgrundlage für MTE

Stand 14.12.2026 · #124 · T-02, T-03, T-05, PR-06, PR-07 · Fachentscheid offen

## Was die 104 Wertwechsel erklären kann

In der Referenzliste suchen 103 der betroffenen Formeln mit `OR(EXACT(...))` das Kürzel aus L in I7 bis I584 der eingebetteten B4-Hierarchie. Eine weitere sucht bis I585. Der Anlageart-Bereich fehlt in dieser Prüfung. Alle 104 Kürzel kommen bereits im gemeinsamen Suchbereich vor. Damit ist das gespeicherte `WAHR` nachvollziehbar.

PR-06 prüft zusätzlich den Anlageart-Bereich. Für alle 23 betroffenen Kombinationen fehlt in diesem Bereich ein passender Eintrag, sowohl in der eingebetteten Hierarchie (328 eingelesene Kombinationen) als auch in der Mastervorlage V2.2.3 (378). Der Versionsunterschied erklärt hier keinen der 104 Wechsel. InfraLink exportiert deshalb `FALSCH`. Die drei Texte in M19 sind Beschriftungen auf Gerätezeilen und werden im B–BG-Vergleich separat gezählt.

| Sicht | Befund |
| --- | --- |
| Objektzeilen | 104 von 1’890 wechseln von wahr auf falsch. Auf AAA entfallen 98, auf BAA 4 und auf CAA 2. |
| Feldgeräte | 33 haben eine unbekannte Kombination. Ein weiteres hat keinen Anlagecode im Gerätenamen. Die Zuordnung über seine Objekte ergibt eine bekannte Kombination. |
| Importbericht | 34 unterschiedliche Geräte mit PR-06, davon 33 mit Kombinationswarnung und eines mit fehlendem Code. Keine Differenz zwischen den betroffenen Gerätezeilen und der Vorschau. |
| Kombinationen | 23 Gruppen aus Anlageart-Bereich, kanonischem Anlageteil und Apparat, verteilt auf sechs Bereiche. |

**T-02 bleibt offen.** Der Wortlaut fordert 34 Geräte mit unbekannter Kombination und ein Gerät ohne Anlagecode. Die gemessenen 34 Meldungen enthalten das Gerät ohne Code bereits. Die separate Prüfung auf 34 unbekannte Kombinationen auf Geräteebene bleibt deshalb rot.

## Nachvollziehen

Den [lokalen Rückvergleich](../README.md#b5-rückvergleich-t-03) ausführen. Die Testdatenbank erhält einen frisch veröffentlichten Master. Die Vorschau muss dessen Versions-ID liefern. Im JSON stehen unter `b4.source` und `b4.master` Prüfsummen über die eingelesenen Hierarchietabellen, Anzahl der Kombinationen und Lesehinweise. Die Originaldateien, der Bericht und die Einzelgruppen bleiben lokal.

Für jede Gruppe in `b4.groups` die Anzahl Geräte (`devices`) mit den Meldungen (`reported`) vergleichen. `objects` zählt alle zugeordneten Objekte und `trueToFalse` die tatsächlichen Wechsel in M. `globalMatches` zählt Treffer in der gemeinsamen Suchmenge der eingelesenen Kürzel. `knownInSourceRange` zählt Geräte, die mit der eingebetteten Hierarchie im eigenen Bereich zulässig wären. Der Test liest gespeicherte Zellwerte. Die Formeln und ihre Grenzen wurden für diese Referenz separat geprüft und sind bei einem Dateiwechsel erneut zu prüfen.

## Entscheidungen vor der Abnahme

- [ ] MTE bestätigt, ob PR-06 für M massgebend bleibt. Empfehlung ist die Prüfung je Bereich gemäss T-05. Für gewünschte zusätzliche Freigaben die betroffenen Gruppen einzeln als B4-Anträge behandeln. Ein globaler Treffer allein erteilt keine Freigabe.
- [ ] MTE klärt die Sollzahl in T-02 oder benennt das zusätzlich erwartete Gerät. Die fehlende Anlagenummer separat berichtigen.
- [x] Für unveränderte Zeilen erhält die [B5-Referenzausgabe](b5-restvergleich.md) die ursprünglichen Prüfwerte. Der Arbeitsstand prüft weiterhin die gebundene Katalogversion.
- [ ] Entscheider, Datum und betroffene Katalogversion in #124 festhalten und T-02 sowie T-03 wiederholen.

Auslaufende Kombinationen sind gemäss PR-07 bekannt und erhalten eine Warnung. Für neue Geräte bleiben sie von der Auswahl ausgeschlossen.
