# Controller und Projektnavigation

FA-551 · FA-552 · FA-554 · FA-555 · Vergleich mit [main vor dieser Änderung](https://github.com/besart951/infralink/commit/063c8225c0932291d3c6e0f18fc74031627b2247)

## Prüfung

- Die Vorlage des Auftraggebers zeigt den Aufbau bei 1248 × 831. Browserprüfung mit echter Anmeldung, lokaler PostgreSQL-Prüfkopie, Controller AAA, 116 Feldgeräten und 663 Objekten. Die Original-Arbeitsmappe und die Screenshots bleiben lokal.
- Der Prüfstatus nennt 314 offene Abweichungen, 277 einzelne Objektabweichungen und 37 Varianten. Der Filter fragt die betroffenen Objekte separat ab. Im geprüften Stand führen die beiden Schaltflächen zu 218 Objekten mit Abweichung und 331 Objekten mit blockierenden Geräte- oder Objektfehlern. Beide Listen im Browser bis zur zweiten Seite kontrolliert. Die Kopfzahlen des Beispielbilds sind keine festen Eingabedaten.
- In der Tabelle ist die Kennung des Feldgeräts vom Systempräfix und von der Vorlage getrennt. Die Zuständigkeit des Feldgeräts steht beim System, die des Objekts beim jeweiligen Objekt. Die sichtbare SPS-Beschreibung folgt den Daten. Bei gleichem Schranknamen zeigt der Pfad die Bezeichnung einmal. Die Initialen gehören zum angemeldeten Konto. Die Glocke zeigt den tatsächlichen Live-Status.
- Die direkt verlinkte SPS wurde im ungefilterten Baum nachgeladen, sichtbar und einziger Tab-Stopp. Die Auswahl erhält den Fokus erst bei Tastaturbedienung. Beide Spalten ein- und ausgeklappt und die Projektauswahl kontrolliert. Katalog bis zur letzten von 121 Vorlagen geladen und nach «Pumpe» gesucht. AaaPue01, AaaPueNN und SpaPueNN gefunden.
- Chromium mit 320, 390, 768, 980, 1050, 1160, 1248 und 1480 Pixeln Breite. Kein horizontaler Überlauf der Seite. Auf schmalen Bildschirmen Schubladen mit Escape geschlossen und Fokusrückgabe geprüft. WCAG 2.1 AA mit axe-core in Hell, Dunkel, geöffneter Objekttabelle und schmaler Ansicht. Die Kontrolle deckte den unpassenden Kontonamen und zu wenig Kontrast bei inaktiven Objekten auf. Nach der Korrektur meldeten die automatisierten Prüfungen keine Verstösse.
- Feldgerät geöffnet und Originalwert im Entwurf geändert. «Alle speichern (1)», Rückgängig, Wiederholen und abschliessendes Rückgängig folgten dem Entwurf. Kopfdaten und Neuanlage geöffnet und ohne Änderungen verworfen. Im Prüflauf blieben die Referenzdaten unverändert.
- Wechsel über BAA und CAA zurück zu AAA. Kopfzeile und tatsächliche Anzahl der Gerätezeilen stimmen überein. BAA 165 Geräte und 820 Objekte, CAA 74 und 407, AAA 116 und 663. Der Schrank enthält 355 Feldgeräte und 1’890 Objekte.
- Touch-Emulation in eigenem Chromium-Kontext mit 390 × 844 und grobem Zeiger. Projekt gewechselt, Bibliothek und Vorlagenkopf angetippt, Feldgerät per Antippen geöffnet und geschlossen. Die Dokumentbreite blieb bei 390. Desktop bei 1248 × 831 auf dem geprüften Zweig in beiden Farbschemata und mit aufgeklappter Objekttabelle wiederholt.
- Die erweiterte Dialogprüfung fand am EDE-Export einen Kontrast von 1.55 und im langen Blockierbericht eine fehlende Tastaturstation. Exportstile auf direkte Auslöser begrenzt. Die Prüfregion steht nun in der Tab-Reihenfolge. Umschalt+Tab und Bild-ab im Browser getestet. Für EDE, Prüfentscheid, Kopfdaten und Neuanlage meldete axe-core nach der Korrektur weder in Hell noch in Dunkel einen Verstoss. Der automatisierte Test ersetzt keine vollständige WCAG-Abnahme.
- Beim ersten Gesamtlauf fehlte im zugänglichen Namen der Systemzelle das Leerzeichen nach der Trennung. Die zusammenhängende Textausgabe besteht den unveränderten Test und die Browserkontrolle. Im Nachlauf bestanden alle 1’021 Tests in 130 Dateien inklusive gesonderter Leistungsmessung. Format, Lint, Typen, Architektur, Knip und Builds bestanden. Der Web-Build gibt weiterhin einen Hinweis zur Paketgrösse aus.

## Standards

- `shell/Drawer.tsx` und `shell/workspace.css` verloren am Desktop beim Einblenden den Fokus. Nach AGENTS.md und Modern Web Guidance übernimmt nun die Einklapptaste. Der neue Regressionstest scheiterte vor der Korrektur. Tastaturablauf in beiden Spalten wiederholt.
- `shell/workspace.css` verschob die Bereichsnavigation unter 1000 px mit `order`. Die Tab-Reihenfolge wich von der Bildschirmposition ab (Modern Web Guidance, CSS Layouts §2). Die mobile Reihenfolge steht jetzt im Markup. Im Browser bis «Firmen und Benutzer» durchlaufen.
- `pages/controller/controller.css` enthielt einen negativen Pixelabstand. Gemäss AGENTS.md wird die gemeinsame Kante nur einmal gezeichnet.
- `shell/AppShell.tsx` und `shell/workspace.css` verwenden das Netzwerkzeichen der Vorlage. Die Iconografie ist in der README des Design-Systems nachgeführt.
- `design-system/domain.tsx` und `shell/workspace.css` ergaben bei ausgeblendetem Titel eine zu kleine Schaltfläche. Die minimalen 24 px aus der README sind als Token gesetzt und gemessen.
- `ObjectFlagFilters.tsx` fehlte die Tausendertrennung. Ergänzt gemäss Design-System für de-CH.
- Prüfrisiko in `shell/CatalogPanel.tsx` nach WCAG 4.1.3. Die Trefferansage wurde bei jeder Suche ersetzt. Der Test reproduzierte die Ersetzung. Die Region bleibt jetzt bei jedem Suchbegriff montiert.
- Ermessensfragen. Die doppelte Tab-Stopp-Logik in `design-system/navigation.tsx` ist zusammengeführt, die wiederholte Einrückung in `shell/workspace.css` entfernt. Das ungenutzte Download-Icon ist entfallen.
- Bestehender Befund ausserhalb des ursprünglichen Diffs. In der Controlleransicht gibt es nun je nach Entwurf eine aktive primäre Aktion.

## Spec

- Die Referenz nennt «Zuständigkeit / System». Zuerst fehlte die eigene «Zuständigkeit P/U» des Feldgeräts aus dem Pflichtenheft in der zweiten Spalte. Ein Beispiel mit P aus dem Gerät prüft die Ergänzung. Die Zuständigkeit des Objekts bleibt separat.
- «Jedes Bedienelement ist per Tastatur erreichbar und hat einen sichtbaren Fokus» (Design-System). Fokus beim Wiederöffnen der Desktopspalten korrigiert. Die Hilfe beschreibt den Geltungsbereich der Tastenkombination zum Speichern.
- FA-552 verlangt die Suche bei 20'000 Objekten in unter einer Sekunde. Der erste Test verwendete vorbereitete Cache-Einträge. T-11 misst jetzt zusätzlich die Suche und beide Filter parallel mit echten PostgreSQL-Daten. Lokal lagen die Zeiten bei 94.0 ms, 128.5 ms und 226.7 ms. Die Grenzwerte gelten auch in der CI.

Keine fachfremde Erweiterung festgestellt. PR-18 und FA-553 erklären die verschiedenen Zählweisen zu offenen Entscheiden und betroffenen Objekten.

**Standards** 10 Befunde inklusive 3 Ermessensfragen, schwerster Punkt war der Fokusverlust. **Spec** 3 Befunde, schwerster Punkt war die fehlende Zuständigkeit. Alle nachgeprüft.
