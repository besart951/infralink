# Pilotprotokoll und Entscheid zur Wiederherstellung · #182

**Stand vom 15. Dezember 2026 · FA-554, FA-708, #35, #137**

**Entscheid vom 20.12.2026.** Es gibt keine dauerhafte Browserkopie und keine Wiederherstellung nach Abbruch. Die Objektliste und die Feldgerätedialoge halten ungespeicherte Eingaben im Arbeitsspeicher des aktuellen Tabs. Nur eine bewusste Aktion schreibt Fachdaten. Eine fachliche Freigabe erfolgt separat.

## Für den Pilotbetrieb

- Filter und Trefferseiten desselben Controllers lassen den Listenentwurf bestehen. Beim Verlassen warnt die App. «Weiter bearbeiten» behält die Eingabe.
- Vor einem Arbeitsplatzwechsel «Alle speichern» wählen, Erfolg prüfen und abmelden. Eine offene Sitzung am gemeinsam genutzten Gerät kann die Eingaben weiter anzeigen. Das Gerät bei Abwesenheit sperren.
- Ein Neuladen mit Bestätigung, Sitzungsende oder Prozessabbruch kann alle ungespeicherten Eingaben kosten. Die [Browserwarnung vor dem Verlassen](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event) ist insbesondere auf Mobilgeräten nicht garantiert. Eine Wiederherstellung nach Neustart wird nicht angeboten.
- Es gibt keine Aufbewahrungsfrist für einen gespeicherten Entwurf, weil die App keine solche Kopie anlegt. Die Inaktivitätsfrist der Anmeldung aus [ADR 0003](../adr/0003-konten-mandanten-rechte.md) und die Feldgerätesperre aus FA-706 sind davon getrennt. Auch der vorhandene Speicher für Theme und bewusst gespeicherte Ansichten ist kein Entwurfsarchiv.
- Bei Rückkehr zum sichtbaren Controller und vor jedem einzelnen Schreibzugriff beim Sammelspeichern, bei Massenänderungen und bei der Übernahme im Feldgerätedialog wird die Sitzung geprüft. Bei bestätigtem Verlust oder Wechsel verlässt die App die Ansicht und leert den Abfragecache. Ein Verbindungsausfall bei der Prüfung bewahrt die Eingabe. Änderungen in anderen Tabs sind erst bei einer Prüfung erkennbar. Die Vorprüfung ist keine atomare Bindung an den nachfolgenden Schreibzugriff. Der Server prüft weiter Sitzung, Mandant, Rechte, Sperre und Version.

## Bei einer späteren Änderung erneut zu klären

Die folgenden Fragen betreffen ausschliesslich einen späteren Wechsel zu gespeicherten Entwürfen. Auch an gemeinsam genutzten Arbeitsplätzen ist derzeit für keine Datenart eine gespeicherte Entwurfskopie zugelassen.

| Wer entscheidet | Offene Frage | Entscheid |
| --- | --- | --- |
| Betrieb und Fachrollen | Soll es bei flüchtigen Eingaben bleiben oder ist eine Wiederherstellung nach Abbruch erforderlich? Welche Arbeitsabläufe rechtfertigen das? | Offen |
| Planer, Unternehmer und MTE | Welche Felder und Datenarten dürfen gespeichert werden? Freitext, Alarmtexte, BMK, Spezifikation und Objektkennungen getrennt bewerten. | Offen |
| Betrieb und Datenschutz | Wo darf eine Kopie liegen? Wie lange ab welcher Aktivität, mit welcher absoluten Höchstdauer und welchem Löschbeleg? | Offen |
| Betrieb und Mandantenverantwortliche | Wie werden Konto, Mandant, Projekt und Controller getrennt? Was gilt nach Rechteentzug und für Supportzugriffe? | Offen |
| Betrieb und Fachrollen | Sind gemeinsam genutzte Arbeitsplätze ausgeschlossen? Wie werden Sperrung, Abmeldung, Kontowechsel und Offlinezeiten behandelt? | Offen |

**Nur bei ausdrücklicher Zulassung** folgt ein eigener Architekturentscheid mit Abnahme. Nach erneuter Anmeldung zuerst Berechtigung, Mandant, Controller und Frist prüfen. Eine Vorschau nur dem berechtigten ursprünglichen Konto anbieten. Basisversionen mit dem aktuellen Stand vergleichen, geänderte Rechte und Gerätesperren prüfen und Konflikte pro Feld bewusst lösen. Erst nach Bestätigung in einen neuen Entwurf übernehmen. Speichern und Freigeben bleiben getrennte Aktionen. Löschung nach erfolgreichem Speichern, Verwerfen, Abmeldung, Ablauf und Kontowechsel einschliesslich Fehlerfällen prüfen.

## Browsernachweis

Chrome 159 unter Windows, 1366 × 768, isolierter Kontext. Synthetische Daten in der Struktur 228 1111 00, BAA, zwei Geräte mit je vier Objekten. Bei der Wiederholung vom 20.12.2026 blieb die Spezifikation des ersten Geräts wegen des offenen Listenentwurfs schreibgeschützt. Beim zweiten Gerät liess sich der Dialogentwurf eingeben und verwerfen. Der erste Entwurf blieb erhalten. Die API-Antworten, die Abmeldung, ein abgelaufener Login und der Wechsel der Sitzungskennung sind simuliert. Das Ereignis für die Rückkehr in den Tab wurde im Browser ausgelöst. Die Zeit bis zum Ablauf wurde nicht abgewartet. Kein Test gegen produktive Identitäten, kein erzwungener Systemabsturz.

| Fall | Ergebnis |
| --- | --- |
| [Liste](tab-draft.png), [schmale Ansicht](tab-narrow.png) und [Spezifikation](tab-form.png) | Der Hinweis nennt den aktuellen Tab und die Grenze der Wiederherstellung. Der Hinweis passt im dunklen Theme bei 320, 390, 683, 1366 und 1920 Pixeln in die Fensterbreite. Die erste Eingabe verschiebt das geprüfte Feld bei 1366 Pixeln nicht. Abbruch des Formulars lässt den Listenentwurf stehen. |
| Speicher und Neuladen | Keine Änderung in localStorage, sessionStorage, IndexedDB-Datenbankliste oder Cache-Storage-Namen im frischen Kontext. Kein automatisches PUT. Chrome zeigte die Rückfrage. Abbrechen behielt die Eingabe, Bestätigen zeigte den gespeicherten Ausgangswert. |
| Verwerfen und Speichern | Bestätigtes Verwerfen entfernt den Entwurf. HTTP 503 bei der Sitzungsprüfung lässt den Entwurf bestehen. Nach erneutem Klick genau ein erfolgreiches PUT. Der gespeicherte Wert ist nach Neuladen sichtbar. |
| Abmeldung | Abbrechen bewahrt den Entwurf und sendet keine Abmeldung. Nach erneutem Abmelden und Bestätigen genau eine Abmeldung. Das nächste Konto sieht nur den gespeicherten Wert. |
| [Sitzungsende und Kontowechsel](tab-ended.png) | Fehlende Sitzung und geändertes Konto verhindern das Schreiben. Ein simuliertes HTTP 401 beim PUT beendet die Ansicht ebenfalls. Bei einer neuen Sitzung desselben Kontos wird die alte Spezifikation nicht übernommen. Alte Fehlermeldungen verschwinden beim Sitzungswechsel. |
| Mehrere Geräte und Treffer | Beim Kontowechsel nach dem ersten erfolgreichen PUT blieb das zweite Gerät unangetastet. Die Massenänderung für vier Treffer wurde beim Kontowechsel vor dem POST abgebrochen. |

In `apps/web` mit `vp dev --port 5195 --strictPort` starten. In einem leeren Verzeichnis den absoluten Pfad zu [session.js](session.js) einsetzen. Das Skript schreibt vier Bilder und beendet seinen separaten Browserkontext.

```sh
playwright-cli -s=session182 open about:blank --browser chrome
playwright-cli -s=session182 run-code --filename /pfad/zum/repo/docs/review-182/session.js
playwright-cli -s=session182 close
```
