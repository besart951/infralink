import type { ClientMessage, ServerMessage } from "@infralink/domain";

export type LiveStatus = "connecting" | "live" | "offline";

type Listener = (message: ServerMessage) => void;

/** Wartezeiten bis zum nächsten Verbindungsversuch; danach bleibt es bei der letzten. */
const BACKOFF_MS = [1000, 2000, 5000, 10_000] as const;

/** Was die Verbindung vom Browser-WebSocket braucht; im Test durch eine Attrappe ersetzbar. */
export type LiveSocket = {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  addEventListener(type: "close", listener: (event: CloseEvent) => void): void;
};

type SocketFactory = (url: string) => LiveSocket;

const OPEN = 1;

/**
 * Live-Verbindung eines Tabs (ADR 0004): verbindet, merkt sich die letzte Ereignisnummer und holt nach einem
 * Unterbruch Verpasstes nach (FA-707). Ohne React, damit sie für sich testbar ist.
 */
export class LiveConnection {
  private socket: LiveSocket | undefined;
  /** Stand des zuletzt erhaltenen Ereignisses («Transaktion:Nummer», ADR 0004). */
  private lastCursor: string | undefined;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private revoked = false;
  get accessLost() {
    return this.revoked;
  }
  private readonly cancelledLocks = new Set<string>();
  private readonly listeners = new Set<Listener>();
  private readonly statusListeners = new Set<(status: LiveStatus) => void>();
  private currentStatus: LiveStatus = "connecting";
  /** Zuletzt gemeldete Ansicht; nach dem Wiederverbinden erneut senden (Präsenz). */
  private view: ClientMessage | undefined;
  private readonly url: string;
  private readonly createSocket: SocketFactory;

  constructor(url: string, createSocket: SocketFactory = (address) => new WebSocket(address)) {
    this.url = url;
    this.createSocket = createSocket;
  }

  get status(): LiveStatus {
    return this.currentStatus;
  }

  start(): void {
    this.closed = false;
    this.open();
  }

  stop(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.socket?.close();
    this.socket = undefined;
  }

  onMessage(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onStatus(listener: (status: LiveStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** FA-706: Das Gerät wurde vor der Antwort zugeklappt. Ein sofortiges unlock
   * könnte auf dem Server noch vor dem Erwerb der Sperre verarbeitet werden. */
  cancelPendingLock(fieldDeviceId: string): void {
    if (this.socket?.readyState === OPEN) {
      this.cancelledLocks.add(fieldDeviceId);
    }
  }

  send(message: ClientMessage): void {
    if (message.type === "lock") {
      this.cancelledLocks.delete(message.fieldDeviceId);
    }
    if (message.type === "view") {
      this.view = message;
    }
    if (this.socket?.readyState === OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private open(): void {
    this.setStatus("connecting");
    const socket = this.createSocket(this.url);
    this.socket = socket;
    this.cancelledLocks.clear();
    socket.addEventListener("message", (event) => {
      if (this.socket === socket) {
        this.receive(event);
      }
    });
    socket.addEventListener("close", (event) => {
      if (this.socket !== socket) {
        return;
      }
      this.socket = undefined;
      this.revoked = event.code === 4403 || event.code === 4401;
      this.setStatus("offline");
      if (!this.closed) {
        const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)] ?? 10_000;
        this.attempt += 1;
        this.timer = setTimeout(() => this.open(), delay);
      }
    });
  }

  private receive(event: MessageEvent): void {
    const message = parseServerMessage(event.data);
    if (message === undefined) {
      return;
    }
    switch (message.type) {
      case "ready": {
        this.attempt = 0;
        this.revoked = false;
        const previous = this.lastCursor;
        this.lastCursor = message.cursor;
        this.setStatus("live");
        if (previous !== undefined && previous !== message.cursor) {
          this.socket?.send(JSON.stringify({ type: "resume", after: previous }));
        }
        if (this.view !== undefined) {
          this.socket?.send(JSON.stringify(this.view));
        }
        break;
      }
      case "event":
        this.lastCursor = message.event.cursor;
        break;
      case "reset":
        this.lastCursor = message.cursor;
        break;
      case "lock-result":
        if (this.cancelledLocks.delete(message.fieldDeviceId)) {
          if (message.ok) {
            this.send({ type: "unlock", fieldDeviceId: message.fieldDeviceId });
          }
          return;
        }
        break;
      case "presence":
      case "error":
        break;
      default: {
        const unknown: never = message;
        return unknown;
      }
    }
    for (const listener of this.listeners) {
      listener(message);
    }
  }

  private setStatus(status: LiveStatus): void {
    if (status === this.currentStatus) {
      return;
    }
    this.currentStatus = status;
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }
}

const SERVER_TYPES = new Set(["ready", "event", "reset", "lock-result", "presence", "error"]);

function isServerMessage(value: unknown): value is ServerMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    SERVER_TYPES.has(value.type)
  );
}

/** Nachricht des Servers; der Server ist vertrauenswürdig, geprüft wird nur die Form. */
function parseServerMessage(data: unknown): ServerMessage | undefined {
  if (typeof data !== "string") {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(data);
    return isServerMessage(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
