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
export function useDeviceLock(
  fieldDeviceId: string,
  options: {
    /** Nur wer bearbeiten darf, sperrt (Review M8). */
    readonly enabled: boolean;
    /** Offene Änderungen im Entwurf: Sperre beim Verlassen behalten, bis gespeichert oder verworfen (ADR 0004). */
    readonly keep: boolean;
    /** Sperre laut Server (Geräteliste); fällt sie weg, ist eine frühere Ablehnung erledigt. */
    readonly serverHolderId: string | undefined;
  },
): DeviceLock {
  const connection = useLive();
  const { enabled, keep, serverHolderId } = options;
  const focused = useRef(false);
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
        // Zeile und Dialog können gleichzeitig dasselbe Gerät anzeigen. Eine passive
        // Ansicht darf die von der anderen Ansicht angeforderte Sperre nicht freigeben.
        if (!pending.current && !held.current) {
          return;
        }
        pending.current = false;
        // Bei schnellem Tab kann der Fokus schon vor der Antwort weitergezogen sein.
        held.current = message.ok && (focused.current || keep);
        if (message.ok && !held.current) {
          connection.send({ type: "unlock", fieldDeviceId });
        }
        lastBeat.current = Date.now();
        setDeniedBy(message.ok ? undefined : (message.holder ?? undefined));
      } else if (message.type === "error") {
        // Keine Antwort auf die Sperre: nicht ewig warten, beim nächsten Fokus erneut versuchen.
        pending.current = false;
      } else if (message.type === "ready") {
        // Nach dem Wiederverbinden ist die alte Sperre mit der Verbindung weg.
        held.current = false;
        pending.current = false;
      }
    });
  }, [connection, fieldDeviceId, keep]);

  useEffect(
    () => () => {
      if (pending.current) {
        connection?.cancelPendingLock(fieldDeviceId);
      }
      if (held.current) {
        connection?.send({ type: "unlock", fieldDeviceId });
      }
    },
    [connection, fieldDeviceId],
  );

  // Hält niemand mehr die Sperre (oder jemand anderes), gilt die alte Ablehnung nicht mehr
  // (React «adjusting state while rendering» statt Effekt).
  const [seenHolder, setSeenHolder] = useState(serverHolderId);
  if (seenHolder !== serverHolderId) {
    setSeenHolder(serverHolderId);
    if (deniedBy !== undefined && deniedBy.userId !== serverHolderId) {
      setDeniedBy(undefined);
    }
  }

  // Nach dem Speichern ohne weitere Änderungen: Sperre freigeben, wenn der Fokus nicht mehr im Gerät ist.
  useEffect(() => {
    if (!keep && !focused.current && held.current) {
      held.current = false;
      connection?.send({ type: "unlock", fieldDeviceId });
    }
  }, [keep, connection, fieldDeviceId]);

  const acquire = useCallback(() => {
    if (!enabled || connection === undefined || held.current || pending.current) {
      return;
    }
    pending.current = true;
    connection.send({ type: "lock", fieldDeviceId });
  }, [enabled, connection, fieldDeviceId]);

  // Redo und Einfügen können den Entwurf ausserhalb eines Eingabefelds wiederherstellen.
  useEffect(() => {
    if (keep) {
      acquire();
    }
  }, [keep, acquire]);

  const activity = useCallback(() => {
    if (!enabled || connection === undefined) {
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
  }, [enabled, acquire, connection, fieldDeviceId]);

  const onBlur = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      // Fokus bleibt im selben Gerät (nächstes Feld): Sperre behalten.
      if (event.currentTarget.contains(event.relatedTarget)) {
        return;
      }
      focused.current = false;
      if (held.current && !keep) {
        held.current = false;
        connection?.send({ type: "unlock", fieldDeviceId });
      }
    },
    [keep, connection, fieldDeviceId],
  );

  const onFocus = useCallback(() => {
    focused.current = true;
    acquire();
  }, [acquire]);

  return {
    handlers: {
      onFocus,
      onBlur,
      onInput: activity,
      onKeyDown: activity,
      onPointerDown: activity,
    },
    deniedBy,
  };
}
