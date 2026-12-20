# B4 in Spalte M – Entscheidungsgrundlage für MTE

Stand 20.12.2026 · #124 · T-02, T-03, T-05, PR-06, PR-07

## Was die 104 Wertwechsel erklären kann

In der Referenzliste suchen 103 der betroffenen Formeln mit `OR(EXACT(...))` das Kürzel aus L in I7 bis I584 der eingebetteten B4-Hierarchie. Eine weitere sucht bis I585. Der Anlageart-Bereich fehlt in dieser Prüfung. Alle 104 Kürzel kommen bereits im gemeinsamen Suchbereich vor. Damit ist das gespeicherte `WAHR` nachvollziehbar.

PR-06 prüft zusätzlich den Anlageart-Bereich. Für alle 23 betroffenen Kombinationen fehlt in diesem Bereich ein passender Eintrag, sowohl in der eingebetteten Hierarchie (328 eingelesene Kombinationen) als auch in der Mastervorlage V2.2.3 (378). Der Versionsunterschied erklärt hier keinen der 104 Wechsel. InfraLink exportiert deshalb `FALSCH`. Die drei Texte in M19 sind Beschriftungen auf Gerätezeilen und werden im B–BG-Vergleich separat gezählt.

| Sicht | Befund |
| --- | --- |
| Objektzeilen | 104 von 1’890 wechseln von wahr auf falsch. Auf AAA entfallen 98, auf BAA 4 und auf CAA 2. |
| Excel-Zeilen | 34 der 357 benannten Gerätezeilen haben eine unbekannte Kombination. Ein betroffener Gerätename kommt zweimal vor. |
| Feldgeräte | 33 haben eine unbekannte Kombination. Ein weiteres hat keinen Anlagecode im Gerätenamen. Die Zuordnung über seine Objekte ergibt eine bekannte Kombination. |
| Importbericht | 35 betroffene Quellzeilen für 34 unterschiedliche Geräte. Die Vorschau trennt die 34 B4-Zeilen für 33 Geräte vom einen fehlenden Anlagecode. |
| Kombinationen | 23 Gruppen aus Anlageart-Bereich, kanonischem Anlageteil und Apparat, verteilt auf sechs Bereiche. |

**T-02 ist nachgewiesen.** Die bisherige Auswertung fasste doppelte Gerätenamen schon vor der Prüfung zusammen. PR-06 prüft jetzt jeden Gerätekopf anhand seiner eigenen Werte in N und O. Der Import legt weiterhin nur ein Gerät pro eindeutigem Namen an.

## Nachvollziehen

Den [lokalen Rückvergleich](../README.md#b5-rückvergleich-t-03) ausführen. Die Testdatenbank erhält einen frisch veröffentlichten Master. Die Vorschau muss dessen Versions-ID liefern. Im JSON stehen unter `b4.source` und `b4.master` Prüfsummen über die eingelesenen Hierarchietabellen, Anzahl der Kombinationen und Lesehinweise. Die Originaldateien, der Bericht und die Einzelgruppen bleiben lokal.

Für jede Gruppe in `b4.groups` die Anzahl Geräte (`devices`) mit den Meldungen (`reported`) vergleichen. `objects` zählt alle zugeordneten Objekte und `trueToFalse` die tatsächlichen Wechsel in M. `globalMatches` zählt Treffer in der gemeinsamen Suchmenge der eingelesenen Kürzel. `knownInSourceRange` zählt Geräte, die mit der eingebetteten Hierarchie im eigenen Bereich zulässig wären. Der Test liest gespeicherte Zellwerte. Die Formeln und ihre Grenzen wurden für diese Referenz separat geprüft und sind bei einem Dateiwechsel erneut zu prüfen.

## Entscheid vom 20.12.2026

Die Referenz bestimmt die Zählweise in T-02. In der [B5-Referenzausgabe](b5-restvergleich.md) bleiben bei unveränderten Daten die gespeicherten Prüfwerte erhalten. Im Arbeitsstand gilt weiterhin PR-06 je Anlageart-Bereich des gebundenen Katalogs. Der fehlende Anlagecode bleibt als Quellbefund sichtbar. Die Prüfung mit Master V2.2.3 und die Wiederholung über den Browser ergaben dieselben Zahlen.

Auslaufende Kombinationen sind gemäss PR-07 bekannt und erhalten eine Warnung. Für neue Geräte bleiben sie von der Auswahl ausgeschlossen.
