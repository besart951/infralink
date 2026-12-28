# 0025 · Abnahmereife aus den Belegen des Pilotauftrags

**Status** Angenommen · FA-827, T-36, #147. Ergänzt ADR 0023 und 0024.

## Entscheid

Zwei weitere Eintragsarten im bestehenden Journal halten Prüfergebnisse und Gesamtbewertungen fest. Dem ersten Nachweis folgt bei jeder neuen Prüfung ein Eintrag mit Bezug zum vorherigen Versuch. Das Journal enthält damit auch fehlgeschlagene Versuche. Seine Version schützt den gelesenen Stand vor konkurrierenden Änderungen. Die bisherigen Einträge bleiben lesbar.

Die Fachlogik ermittelt für jede Voraussetzung den letzten Versuch und prüft die nötige Belegart. Lokale Proben nehmen keine externen Bestätigungen auf. Bei T-11 und Wiederanlauf werden die gemessenen Werte zusätzlich gegen das Pflichtenheft geprüft. Für T-12 stammt das Ergebnis aus dem gespeicherten Rückvergleich zum gewählten freigegebenen Stand und der im Auftrag ausgewiesenen Device Instance von AAA. Ein späterer Vergleich derselben Belegart für dieselbe Lieferung macht die frühere Zuordnung prüfbedürftig.

Die API prüft die Voraussetzungen bei einer positiven Bewertung erneut. Die Bewertung hält eine Lesesperre auf den beteiligten SPS bis zum Speichern. Das Protokollieren eines GMS-Vergleichs sperrt dieselbe SPS exklusiv. So kann sich der geprüfte Beleg zwischen Lesen und Entscheid nicht ändern. Die unveränderlichen Freigaben brauchen keine zusätzlichen Datenbankrechte. Ein geänderter Vergleich oder ein geändertes Ziel sperrt betroffene offene Entwürfe ohne Verlust der Eingaben. Die Benutzeroberfläche zeigt den Grund jeder Sperre. Eine Gesamtbewertung bezieht sich auf den gelesenen Stand und bleibt im Verlauf, sobald ein neuer Eintrag sie überholt. Die Belege für reale Betriebsaufgaben bleiben in der geschützten Ablage der zuständigen Stellen.

## Folgen

Kein neuer Datenbanktyp oder separater Freigabeschalter ist erforderlich. Die Bewertung hat keine betriebliche Wirkung. Die Anlagedatenbank bleibt führend, B5 dient als Kontrollstand und das Austauschformat ist XLSX.
