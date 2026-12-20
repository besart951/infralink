import { describe, expect, test, vi } from "vite-plus/test";
import type { ServerMessage } from "@infralink/domain";
import type { LiveSocket } from "./live-connection.ts";
import { LiveConnection } from "./live-connection.ts";

class FakeSocket implements LiveSocket {
  readyState = 1;
  readonly sent: Array<string> = [];
  private readonly messages: Array<(event: MessageEvent) => void> = [];
  private readonly closes: Array<() => void> = [];

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.emitClose();
  }

  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
  addEventListener(type: "close", listener: () => void): void;
  addEventListener(type: "message" | "close", listener: (event: MessageEvent) => void): void {
    if (type === "message") {
      this.messages.push(listener);
    } else {
      this.closes.push(() => listener(new MessageEvent("close")));
    }
  }

  emitMessage(data: ServerMessage): void {
    for (const listener of this.messages) {
      listener(new MessageEvent("message", { data: JSON.stringify(data) }));
    }
  }

  emitClose(): void {
    for (const listener of this.closes) {
      listener();
    }
  }
}

describe("Live-Verbindung (FA-707, ADR 0004)", () => {
  test("nach Unterbruch: neu verbinden, Verpasstes ab der letzten Nummer holen, Ansicht erneut melden", () => {
    vi.useFakeTimers();
    const sockets: Array<FakeSocket> = [];
    const connection = new LiveConnection("ws://x/realtime", () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    });
    const statuses: Array<string> = [];
    connection.onStatus((status) => statuses.push(status));
    connection.start();
    sockets[0]?.emitMessage({ type: "ready", cursor: "900:10", userId: "u" });
    connection.send({ type: "view", controllerId: "c1", fieldDeviceId: null });
    sockets[0]?.emitMessage({
      type: "event",
      event: {
        seq: 12,
        cursor: "901:12",
        entity: "plant",
        entityId: "p",
        operation: "update",
        version: 2,
        changedFields: [],
        scope: null,
        actorId: null,
        visibility: { kind: "tenant" },
      },
    });
    sockets[0]?.emitClose();
    expect(statuses).toEqual(["live", "offline"]);
    vi.advanceTimersByTime(1000);
    sockets[1]?.emitMessage({ type: "ready", cursor: "950:20", userId: "u" });
    expect(sockets[1]?.sent).toEqual([
      JSON.stringify({ type: "resume", after: "901:12" }),
      JSON.stringify({ type: "view", controllerId: "c1", fieldDeviceId: null }),
    ]);
    connection.stop();
    vi.useRealTimers();
  });
});

test("T-13: Nach Zuklappen die ausstehende Sperre erst nach Bestätigung freigeben", () => {
  const socket = new FakeSocket();
  const connection = new LiveConnection("ws://x/realtime", () => socket);
  connection.start();
  socket.emitMessage({ type: "ready", cursor: "1:1", userId: "u" });
  const lock = { type: "lock", fieldDeviceId: "d" } as const;
  const result = { type: "lock-result", fieldDeviceId: "d", ok: true, holder: null } as const;
  connection.send(lock);
  connection.cancelPendingLock("d");
  expect(socket.sent).toHaveLength(1);
  socket.emitMessage(result);
  expect(socket.sent[1]).toBe(JSON.stringify({ type: "unlock", fieldDeviceId: "d" }));
  // Wird das Gerät neu fokussiert, gilt die neue Anforderung.
  connection.send(lock);
  connection.cancelPendingLock("d");
  connection.send(lock);
  socket.emitMessage(result);
  expect(socket.sent).toHaveLength(4);
  connection.stop();
});
