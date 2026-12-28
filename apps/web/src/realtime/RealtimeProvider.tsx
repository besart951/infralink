import type { PresenceEntry, ServerMessage } from "@infralink/domain";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { createContext, use, useEffect, useState, useSyncExternalStore } from "react";
import { API_URL } from "../config.ts";
import { invalidationsFor, isDeviceQuery } from "./invalidation.ts";
import type { LiveStatus } from "./live-connection.ts";
import { LiveConnection } from "./live-connection.ts";

const LiveContext = createContext<LiveConnection | undefined>(undefined);

/** WebSocket-Adresse der API (`http` → `ws`). */
function realtimeUrl(apiUrl: string, tenantId: string): string {
  const url = new URL("/realtime", apiUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("tenant", tenantId);
  return url.toString();
}

/**
 * Eine Live-Verbindung pro Tab und Mandant (ADR 0004). Ereignisse anderer laden die betroffenen Abfragen neu,
 * ohne dass jemand die Seite neu lädt (FA-707); nach `reset` lädt der ganze Mandant neu.
 */
export function RealtimeProvider({
  tenantId,
  children,
}: {
  readonly tenantId: string;
  readonly children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const [connection] = useState(() => new LiveConnection(realtimeUrl(API_URL, tenantId)));
  useEffect(() => {
    const stopRights = connection.onStatus((status) => {
      if (status === "offline" && connection.accessLost) {
        void queryClient.resetQueries({ queryKey: ["tenant", tenantId, "structure", "costing"] });
        void queryClient.resetQueries({ queryKey: ["tenant", tenantId, "structure", "handovers"] });
        void queryClient.resetQueries({ queryKey: ["tenant", tenantId, "structure", "pilots"] });
        void queryClient.invalidateQueries({ queryKey: ["me", "tenants"] });
        void queryClient.invalidateQueries({ queryKey: ["session"] });
      }
    });
    const stop = connection.onMessage((message: ServerMessage) => {
      // FA-820 · Entzogene Rechte sind im nachgeholten Verlauf womöglich nicht mehr sichtbar.
      if (message.type === "ready" || message.type === "reset") {
        void queryClient.invalidateQueries({ queryKey: ["session"] });
        void queryClient.invalidateQueries({ queryKey: ["me", "tenants"] });
        void queryClient.invalidateQueries({ queryKey: ["tenant", tenantId] });
        return;
      }
      if (message.type !== "event") {
        return;
      }
      for (const target of invalidationsFor(tenantId, message.event)) {
        void queryClient.invalidateQueries(
          target.kind === "devices"
            ? { predicate: (query) => isDeviceQuery(tenantId, query.queryKey) }
            : { queryKey: target.key },
        );
      }
    });
    connection.start();
    return () => {
      stopRights();
      stop();
      connection.stop();
    };
  }, [connection, queryClient, tenantId]);
  return <LiveContext value={connection}>{children}</LiveContext>;
}

/** Live-Verbindung; ausserhalb des Providers (Tests, Anmeldung) gibt es keine. */
export function useLive(): LiveConnection | undefined {
  return use(LiveContext);
}

const NO_STATUS = () => () => undefined;

export function useLiveStatus(): LiveStatus | undefined {
  const connection = useLive();
  return useSyncExternalStore(
    connection === undefined ? NO_STATUS : (notify) => connection.onStatus(notify),
    () => connection?.status,
  );
}

/** Wer am Controller arbeitet (Pflichtenheft 7.4); meldet zugleich die eigene Ansicht. */
export function usePresence(
  controllerId: string | undefined,
  fieldDeviceId: string | null,
): ReadonlyArray<PresenceEntry> {
  const connection = useLive();
  const [entries, setEntries] = useState<ReadonlyArray<PresenceEntry>>([]);
  useEffect(() => {
    if (connection === undefined || controllerId === undefined) {
      return;
    }
    const stop = connection.onMessage((message) => {
      if (message.type === "presence" && message.controllerId === controllerId) {
        setEntries(message.entries);
      }
    });
    connection.send({ type: "view", controllerId, fieldDeviceId });
    return stop;
  }, [connection, controllerId, fieldDeviceId]);
  useEffect(() => {
    if (connection === undefined || controllerId === undefined) {
      return;
    }
    return () => connection.send({ type: "view", controllerId: null, fieldDeviceId: null });
  }, [connection, controllerId]);
  return controllerId === undefined ? [] : entries;
}
