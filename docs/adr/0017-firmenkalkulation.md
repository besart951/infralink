# 0017 · Firmeninterne Kalkulation und freigegebene Offerte

Angenommen für FA-820, T-27 und #266. Ergänzt ADR 0002, 0003, 0004 und 0016.

## Zugriffe

Eine Preis- und Leistungsliste gehört zur Firma im Mandanten. Ein Kalkulationsstand ist zusätzlich an ein Projekt gebunden. Die Anwendung prüft die Firmenzugehörigkeit und den Projektzugriff bei jeder Anfrage neu. Ein frei übergebener Firmenschlüssel ist für diese Auswahl unzulässig. Ein Projekt mit Bearbeitungsrecht erlaubt der zugewiesenen Planer- oder Unternehmerfirma den Einblick in die eigenen internen Stände. Neue Stände und Freigaben folgen dem bisherigen Schreibrecht im offenen Projekt, Phase 3 für Planer und Phase 5 für Unternehmer. Ein reiner Lesezugang sieht keine internen Werte.

- Jede Transaktion setzt zuerst den Mandanten. Erst nach der Prüfung setzt sie den Firmenkontext transaktionslokal. Die Tabellen prüfen Mandant und Firma sowohl über Filter als auch über RLS.
- Jede Speicherung erzeugt eine unveränderliche Fassung mit Urheber, Zeitpunkt und Verweis auf den vorherigen Stand. Diese Kette ist das firmeninterne Protokoll. Allgemeine Auditansichten, Mandantenausgabe, Excel B5, Geräte und Pläne erhalten keine internen Daten. Live-Ereignisse enthalten nur die Information zur Aktualisierung und werden nach Firma und Recht gefiltert.
- Die Freigabe kopiert ausschliesslich die gewählte Kundensicht in eine eigene Tabelle. Nur das absendende Unternehmen mit Projektberechtigung und der Bauherr sehen sie. Auch ein Mandanten-Admin hat keinen Zugriff auf die internen Fassungen anderer Firmen. Ein anderer Anbieter sieht weder die Offerte noch einen Hinweis auf sie. Keine automatische Freigabe, kein E-Mail-Versand, keine ERP-Verbindung.
- Die Firma kann frühere eigene Stände erneut öffnen, als Grundlage verwenden und vergleichen. Jede einzelne Freigabe erfordert eine Bestätigung. Eine bereits veröffentlichte Offerte bleibt unverändert. Dieselbe Kalkulation darf erneut freigegeben werden, etwa in einer anderen Detailtiefe. Die Firma kann die Freigaben mit der zugrunde liegenden Kalkulation und dem damaligen Urheber nachvollziehen. Der Name wird mit jeder Fassung eingefroren. Ein Nachtrag stellt den neuen Gesamtbetrag und die Differenz zur ausdrücklich gewählten freigegebenen Basisofferte im selben Projekt dar.

## Preise und Mengengerüst

Die Version einer Liste umfasst Herkunft, Gültigkeitszeitraum und Währung CHF. Der Import liest drei Tabellenblätter «Liste», «Artikelpreise» und «Leistungen» mit den angegebenen Spaltentiteln als Werte. Die Vorschau wird vor dem Speichern geprüft. Preisreferenz und Einheit müssen zusammen genau passen. Ein unbekannter Preis oder ein nicht gesetzter Ansatz bleibt offen. Ein ausdrücklich gesetzter Betrag 0 bleibt 0.

Der vereinfachte Budgetmodus nimmt frei bezeichnete Beträge auf. Die Detailkalkulation verwendet einen bestimmten, gespeicherten Materialauszug und eine gültige Listenversion am ausdrücklich gewählten Stichtag. Die Rechnung unterscheidet bestätigte, manuelle und optional geschätzte Mengen. Zusätzliche Tätigkeiten verwenden die Anzahl verschiedener Geräte, die Anzahl materialisierter BACnet-Objekte oder die Anzahl Funktionsbausteine in den aktuellen Beschrieben des Projekts. Die gewählte Leistung liefert Minuten je Einheit und Stundenansatz. Abweichende Werte im Projekt erfordern einen Vermerk und ändern den Firmenkatalog nicht.

## Rechenweg und Offenlegung

- Beträge in Rappen, Mengen in Tausendsteln und Prozente in Hundertstel Prozent. Ganze Zahlen und kaufmännische Rundung auf Rappen je Position und Rechenschritt.
- Material ergibt sich aus Menge mal Preis abzüglich Rabatt. Arbeit ergibt sich aus Anzahl mal Minuten je Einheit mal Ansatz pro Stunde geteilt durch 60.
- Zuschlag auf die Summe der Positionen, Reserve auf die Summe einschliesslich Zuschlag. Für die Zielmarge am Verkaufspreis wird die so gebildete Summe durch eins abzüglich des Margenanteils geteilt. Der Rechenweg ist vor der Speicherung sichtbar. Keine Steuerberechnung oder Währungsumrechnung.
- Für die Offerte werden die Verkaufspreise anteilig auf die Positionen verteilt. Der Ausgleich der Rappen erfolgt deterministisch. Je nach Auswahl zeigt die Kundensicht nur das Total, Gruppen oder Positionen. Interne Quellen, Einkaufswerte, Rabatte, Zeitansätze, Zuschläge, Reserven und Marge werden in keiner Detailtiefe ausgegeben. Die Freigabe verlangt einen vollständigen Stand und eine bestätigte Vorschau.
