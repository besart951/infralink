import type { LockHolder } from "@infralink/domain";
import { LOCK_HEARTBEAT_MS } from "@infralink/domain";
import type { FocusEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "./RealtimeProvider.tsx";

export type DeviceLock = {
  /** Auf den Bereich des Feldgeräts legen: Fokus sperrt, Verlassen gibt frei, Eingaben halten die Sperre. */
  readonly handlers: {
    readonly onFocus: (event: FocusEvent<HTMLElement>) => void;
    readonly onBlur: (event: FocusEvent<HTMLElement>) => void;
    readonly onInput: () => void;
    readonly onKeyDown: () => void;
    readonly onPointerDown: () => void;
  };
  /** Jemand anderes hat die Sperre, gemeldet als Antwort auf den eigenen Versuch. */
  readonly deniedBy: LockHolder | undefined;
};

/**
 * Sperre ohne eigenen Knopf (FA-706, ADR 0001 Abschnitt 5): Fokus in ein Feld des Geräts holt sie still, Tippen
 * und Klicken halten sie mit einem Heartbeat höchstens alle 30 s, Verlassen des Geräts gibt sie frei. Ohne
 * Live-Verbindung bleibt alles bedienbar; der Server prüft beim Speichern trotzdem.
 */
export function useDeviceLock(fieldDeviceId: string): DeviceLock {
  const connection = useLive();
  const held = useRef(false);
  const pending = useRef(false);
  const lastBeat = useRef(0);
  const [deniedBy, setDeniedBy] = useState<LockHolder>();

  useEffect(() => {
    if (connection === undefined) {
      return;
    }
    return connection.onMessage((message) => {
      if (message.type === "lock-result" && message.fieldDeviceId === fieldDeviceId) {
        pending.current = false;
        held.current = message.ok;
        lastBeat.current = Date.now();
        setDeniedBy(message.ok ? undefined : (message.holder ?? undefined));
      } else if (message.type === "ready") {
        // Nach dem Wiederverbinden ist die alte Sperre mit der Verbindung weg.
        held.current = false;
        pending.current = false;
      }
    });
  }, [connection, fieldDeviceId]);

  useEffect(
    () => () => {
      if (held.current) {
        connection?.send({ type: "unlock", fieldDeviceId });
      }
    },
    [connection, fieldDeviceId],
  );

  const acquire = useCallback(() => {
    if (connection === undefined || held.current || pending.current) {
      return;
    }
    pending.current = true;
    connection.send({ type: "lock", fieldDeviceId });
  }, [connection, fieldDeviceId]);

  const activity = useCallback(() => {
    if (connection === undefined) {
      return;
    }
    if (!held.current) {
      acquire();
      return;
    }
    if (Date.now() - lastBeat.current >= LOCK_HEARTBEAT_MS) {
      lastBeat.current = Date.now();
      connection.send({ type: "heartbeat", fieldDeviceId });
    }
  }, [acquire, connection, fieldDeviceId]);

  const onBlur = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      // Fokus bleibt im selben Gerät (nächstes Feld): Sperre behalten.
      if (event.currentTarget.contains(event.relatedTarget)) {
        return;
      }
      if (held.current) {
        held.current = false;
        connection?.send({ type: "unlock", fieldDeviceId });
      }
    },
    [connection, fieldDeviceId],
  );

  return {
    handlers: {
      onFocus: acquire,
      onBlur,
      onInput: activity,
      onKeyDown: activity,
      onPointerDown: activity,
    },
    deniedBy,
  };
}
