import type { ClientMessage, LiveEvent } from "@infralink/domain";
import { visibilityOf } from "@infralink/domain";
import { z } from "zod";
import { cursorOf, formatCursor } from "../db/change-log.ts";
import type { domainEvents } from "../db/schema/index.ts";

/** Eingehende Nachrichten prüft der Server wie jede API-Eingabe (ADR 0004). */
const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("resume"), after: z.string().max(48) }),
  z.object({
    type: z.literal("view"),
    controllerId: z.uuid().nullable(),
    fieldDeviceId: z.uuid().nullable(),
  }),
  z.object({ type: z.literal("lock"), fieldDeviceId: z.uuid() }),
  z.object({ type: z.literal("heartbeat"), fieldDeviceId: z.uuid() }),
  z.object({ type: z.literal("unlock"), fieldDeviceId: z.uuid() }),
]);

/** Text einer WebSocket-Nachricht als Client-Nachricht; `undefined` bei ungültigem Inhalt. */
export function parseClientMessage(text: string): ClientMessage | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = clientMessageSchema.safeParse(json);
  return parsed.success ? parsed.data : undefined;
}

type DomainEventRow = typeof domainEvents.$inferSelect;

export function toLiveEvent(row: DomainEventRow): LiveEvent {
  return {
    seq: row.seq,
    cursor: formatCursor(cursorOf(row)),
    entity: row.entity,
    entityId: row.entityId,
    operation: row.operation,
    version: row.version,
    changedFields: row.changedFields ?? [],
    scope: row.scope,
    actorId: row.actorId,
    visibility: visibilityOf(row.visibility, row.visibilityId, row.projectId),
  };
}
