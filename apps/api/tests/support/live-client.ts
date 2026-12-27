import type { ClientMessage, ServerMessage } from "@infralink/domain";
import WebSocket from "ws";
import { WEB_ORIGIN } from "./harness.ts";
import type { Harness } from "./harness.ts";
/** Nachrichten des Tests; «lock» ohne Gerät prüft die Ablehnung ungültiger Nachrichten. */
type Outgoing = ClientMessage | { readonly type: "lock" };

type Client = {
  readonly socket: WebSocket;
  readonly messages: Array<ServerMessage>;
  send(message: Outgoing): void;
  waitFor<T extends ServerMessage>(
    match: (message: ServerMessage) => message is T,
    ms?: number,
  ): Promise<T>;
  close(): Promise<void>;
};

function isMessage(value: unknown): value is ServerMessage {
  return typeof value === "object" && value !== null && "type" in value;
}

export function connect(
  h: Harness,
  email: string | undefined,
  origin = WEB_ORIGIN,
  tenant = h.tenant,
): Promise<Client> {
  const headers = email === undefined ? { origin } : { origin, cookie: h.cookieOf(email) };
  const socket = new WebSocket(`ws://${h.baseUrl}/realtime?tenant=${tenant}`, { headers });
  const messages: Array<ServerMessage> = [];
  const waiters: Array<() => void> = [];
  socket.on("message", (data) => {
    const value: unknown = JSON.parse(String(data));
    if (isMessage(value)) {
      messages.push(value);
      for (const wake of waiters.splice(0)) {
        wake();
      }
    }
  });
  const client: Client = {
    socket,
    messages,
    send: (message) => socket.send(JSON.stringify(message)),
    waitFor: async (match, ms = 1000) => {
      const deadline = Date.now() + ms;
      for (;;) {
        const found = messages.find(match);
        if (found !== undefined) {
          return found;
        }
        const left = deadline - Date.now();
        if (left <= 0) {
          throw new Error(`Nachricht nicht innert ${ms} ms: ${JSON.stringify(messages)}`);
        }
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
          setTimeout(resolve, left);
        });
      }
    },
    close: () =>
      new Promise((resolve) => {
        socket.once("close", () => resolve());
        socket.close();
      }),
  };
  return new Promise((resolve, reject) => {
    socket.once("unexpected-response", (_request, response) =>
      reject(new Error(`HTTP ${response.statusCode}`)),
    );
    socket.once("error", reject);
    socket.once("message", () => resolve(client));
  });
}

export const isReady = (
  message: ServerMessage,
): message is Extract<ServerMessage, { type: "ready" }> => message.type === "ready";

export function eventFor(entity: string, entityId?: string) {
  return (message: ServerMessage): message is Extract<ServerMessage, { type: "event" }> =>
    message.type === "event" &&
    message.event.entity === entity &&
    (entityId === undefined || message.event.entityId === entityId);
}
