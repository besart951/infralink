# 0021 · Programmierte Instanzen und Nachweis je SPS

**Status** Angenommen für FA-823 und T-32 gemäss den Entscheiden zu [#88](https://github.com/besart951/infralink/issues/88) und [#143](https://github.com/besart951/infralink/issues/143).

## Ausgangslage

B5 enthält Objektadressen pro Gerät. Die Nummern der laufenden SPS fehlen dort. Vorschläge aus der EDE-Prüfausgabe können sich beim Ergänzen der Objektliste ändern. Ein Auszug darf deshalb weder unbemerkt Namen korrigieren noch Nummern allein anhand eines Suffixes zuteilen.

## Entscheid

Das Modul für EDE verarbeitet einen bestätigten UTF-8-Auszug im internen JSON-Vergleichsformat aus T-12. Ein SPS-Auszug braucht nur die Identitätsdaten. Zustände und Einheit sind für den späteren GMS-Rückvergleich relevant. Das Format ist als lokale Eingabeschnittstelle dokumentiert. OP-02 bleibt offen.

Eine Übernahme nutzt dieselben Rechte für Ausführungsdaten wie die Bearbeitung der Instanznummer am Objekt. Mit Strukturberechtigung allein ist die Vorschau möglich. Mehrdeutige JSON-Schlüssel werden vor dem Vergleich abgelehnt.

Die Vorschau verknüpft Dateiprüfsumme, Mandant, Benutzer, SPS, das Mandantenschema und den geordneten Arbeitsstand einschliesslich der Feldgeräteversionen mit dem letzten Übernahmestand. Beim Übernehmen sendet der Browser die gewählte Datei erneut. Der Server liest und vergleicht sie unter der SPS-Schreibsperre nochmals. Er leitet die erlaubte Zielmenge aus seinem Datenstand ab. Eine veraltete Vorschau wird verworfen. Keine Rohdatei im Datenmodell oder Browser-Speicher.

Ein unveränderlicher Eintrag je Übernahme hält Zuordnungen und Herkunft fest. Den aktuellen Nachweis bestimmen die jeweils jüngsten Zuordnungen je Objekt und die Übereinstimmung von Objekt-ID, Device Instance, vollständigem Namen, Typ und Nummer. Nummern stehen weiterhin am materialisierten BACnet-Objekt. Der Verlauf überlebt spätere Änderungen am Gerät.

SPS-Sperre, Gerätesperren, optimistische Versionen und PR-12 sichern die Transaktion. Gerät und Objekt erhalten bei einer Nummernänderung höhere Versionen. Das Protokoll hält den Nachweis auch fest, wenn die bereits eingetragene Nummer stimmt. Eine Übernahme erzeugt ein gemeinsames Live-Ereignis im betroffenen Controller.

## Folgen

Änderungen bleiben nachvollziehbar. Bei abweichendem Namen ist die ausdrückliche Zuordnung wiederholbar. Konflikte zwischen zwei besetzten Nummern werden nicht automatisch getauscht. Die Fachstelle klärt sie vor einer erneuten Übernahme. Die Freigabe der EDE-Lieferung und die spätere GMS-Bestätigung bleiben eigenständige Schritte.
