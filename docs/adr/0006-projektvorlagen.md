# ADR 0006: Projektvorlagen

- Status: angenommen
- Datum: 2026-12-09
- Bezug: Pflichtenheft FA-405, FA-409 bis FA-413, PR-18, 6.2, T-02, T-16; ADR 0002, ADR 0004

## Kontext

In der Referenzliste 228 1111 00 weichen viele Geräte in ihrer Objektmenge von «Definition AT Funktionen» ab (z. B. AaaVerNN ohne AV01 und AI01), und einzelne Apparate wie Ulh haben gar keine Vorlage. Das Pflichtenheft verlangt dafür Projektvorlagen: Varianten einer Katalogvorlage oder neue Vorlagen, die nur im Projekt gelten (geklärt am 9.12.2026). Offen war, wie sie gespeichert werden, wie Feldgeräte sie referenzieren und wie Updates und Prüfung funktionieren.

## Entscheid

**Eigene Tabelle `project_template`.** Pro Mandant und Projekt: Muster (z. B. `AaaVerNN`), Variante (ab 2; Variante 1 ist die Katalogvorlage), Titel, Anlageteil, Apparat, Position, Kategorie, Basis (Katalogversion und Vorlagenversion, leer bei neuem Apparat), Objekte als `jsonb` im Format der Katalogvorlage, eine eigene Revisionsnummer, Bestätigungsstatus (`open`, `confirmed`) und optional der B4-Antrag. Eindeutig ist (Projekt, Muster, Variante). RLS und optimistische Sperre wie alle Mandantentabellen. Kataloge bleiben unverändert (FA-412).

**Feldgerät verweist auf die Projektvorlage.** `field_device.project_template_id` (leer = Katalogvorlage). `template_version` hält bei Projektvorlagen deren Revision; `catalog_version_id` bleibt für B2, B3 und B4. So funktioniert «veraltet» (FA-405) für beide Arten gleich: Eine Änderung an der Projektvorlage erhöht die Revision, die Geräte zeigen den Unterschied und übernehmen ihn nur bewusst. Eine Projektvorlage, die Geräte nutzen, lässt sich nicht löschen.

**Basis veraltet (FA-413).** Die Projektvorlage merkt sich die Version ihrer Basis. Gibt es in der neuesten veröffentlichten Katalogversion eine höhere Version desselben Musters, zeigt sie «Basis veraltet» mit dem Unterschied. Übernommen wird nichts automatisch.

**Rechte nach Projektphase.** Bauherr/MTE immer; Planer in Phase 3, Unternehmer in Phase 5, jeweils mit Schreibzugriff auf das Projekt; Lesezugriff nie. Nur in offenen Projekten. Der Server prüft das bei jedem Schreibzugriff.

**Bestätigung (PR-18).** Eine neue oder geänderte Projektvorlage steht auf `open`. Beim Prüfen erscheint sie einmal als Warnung mit ihren Unterschieden zur Basis, nicht pro Gerät. Bauherr/MTE bestätigt sie; jede Änderung setzt sie wieder auf `open`.

**Neuer Apparat (FA-411).** Eine Projektvorlage ohne Basis legt im selben Schritt einen B4-Antrag für Anlage, Anlageteil und Apparat an. MTE entscheidet ihn wie jeden B4-Antrag.

**Live-Ereignisse.** Änderungen schreiben ein Ereignis `project-template` mit Sichtbarkeit `project` in dieselbe Transaktion (ADR 0004).

## Folgen

- Der B5-Import kann pro unterschiedlicher Objektmenge eine Variante anlegen, statt Abweichungen an jedem Gerät zu speichern.
- Alle Stellen, die bisher die Katalogvorlage eines Geräts laden, gehen über eine gemeinsame Funktion, die Projektvorlagen berücksichtigt.
- Projektvorlagen werden mit dem Projekt nicht gelöscht, solange Geräte sie nutzen; ein abgeschlossenes Projekt behält sie lesend.
