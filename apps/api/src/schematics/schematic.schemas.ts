import { BACNET_OBJECT_TYPES, PLAN_LIMITS, outlineArea } from "@infralink/domain";
import { createDeviceBody } from "../devices/field-device.schemas.ts";
import { REVISION_STATES } from "@infralink/domain";
import { CASE_STATES } from "../db/schema/schematics.ts";
import { z } from "zod";

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((v) => Buffer.from(v, "utf8").toString("utf8") === v && !v.includes("\u0000"));
const title = text(200).refine((v) => v.trim().length > 0);
const key = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const coordinate = z.number().min(0).max(1);
const point = z.strictObject({ x: coordinate, y: coordinate });
const page = z.int().min(1).max(PLAN_LIMITS.pages);
const flow = z.number().nonnegative().max(PLAN_LIMITS.airflow).nullable();
const count = z.int().min(0).max(PLAN_LIMITS.io).nullable();
const version = z.int().positive();
const unique = (rows: ReadonlyArray<{ id: string }>) =>
  new Set(rows.map((row) => row.id)).size === rows.length;

export const drawingSchema = z
  .strictObject({
    pages: z
      .array(
        z.strictObject({
          capacity: z.union([flow, z.strictObject({ supply: flow, extract: flow })]),
          note: text(2000),
        }),
      )
      .min(1)
      .max(PLAN_LIMITS.pages),
    rooms: z
      .array(
        z.strictObject({
          id: key,
          page,
          name: title,
          outline: z
            .array(point)
            .max(PLAN_LIMITS.outline)
            .refine(
              (points) =>
                !points.length || (points.length >= 3 && outlineArea(points) > Number.EPSILON),
            ),
          supply: flow,
          extract: flow,
        }),
      )
      .max(PLAN_LIMITS.rooms),
    zones: z
      .array(z.strictObject({ id: key, name: title, roomId: key.nullable() }))
      .max(PLAN_LIMITS.zones),
    positions: z
      .array(
        z.strictObject({
          ...point.shape,
          id: key,
          page,
          source: point.extend({ symbol: title }).nullable(),
          label: title,
          zoneId: key.nullable(),
          bmk: text(160),
          signal: text(160),
          communication: text(160),
          note: text(2000),
          estimate: z.strictObject({ DO: count, AO: count, DI: count, AI: count }),
        }),
      )
      .max(PLAN_LIMITS.positions),
  })
  .refine((drawing) => {
    const { pages, rooms, zones, positions } = drawing;
    const roomIds = new Set(rooms.map((r) => r.id)),
      zoneIds = new Set(zones.map((z) => z.id));
    return (
      unique(rooms) &&
      unique(zones) &&
      unique(positions) &&
      rooms.every((r) => r.page <= pages.length) &&
      zones.every((z) => z.roomId === null || roomIds.has(z.roomId)) &&
      positions.every((p) => p.page <= pages.length && (p.zoneId === null || zoneIds.has(p.zoneId)))
    );
  });

const revisionHeading = z.strictObject({
  number: text(80),
  title,
  trade: text(80),
  index: text(40)
    .transform((v) => v.trim())
    .pipe(z.string().min(1)),
});
const identifier = z.strictObject({ id: z.uuid(), version });
const revisionInput = revisionHeading.extend({ parent: identifier.optional() });
export type RevisionInput = z.infer<typeof revisionInput>;
export const uploadBody = z
  .strictObject({
    revision: z
      .string()
      .transform((raw, ctx) => {
        try {
          const parsed = revisionInput.safeParse(JSON.parse(raw));
          if (parsed.success) {
            return parsed.data;
          }
        } catch {
          /* Eine gemeinsame Meldung bei ungültigem JSON und falschem Format. */
        }
        ctx.addIssue({ code: "custom", message: "Bitte Planreihe und Revisionsindex prüfen." });
        return z.NEVER;
      })
      .optional(),
    drawing: z.string().transform((raw, ctx) => {
      try {
        const parsed = drawingSchema.safeParse(JSON.parse(raw));
        if (parsed.success) {
          return parsed.data;
        }
      } catch {
        // Dieselbe Meldung für unlesbares JSON und fehlerhafte Zuordnungen.
      }
      ctx.addIssue({
        code: "custom",
        message: "Planangaben ungültig. Bitte Seiten und Markierungen prüfen.",
      });
      return z.NEVER;
    }),
    // FileInterceptor liefert den Dateiteil getrennt. In OpenAPI bleibt er Pflicht.
  })
  .meta({
    required: ["file", "drawing"],
    properties: {
      revision: { type: "string", description: "Revisionsangaben als JSON (FA-809)" },
      file: { type: "string", format: "binary" },
      drawing: { type: "string", description: "Planstand als JSON (FA-801)" },
    },
  });
export type UploadBody = z.infer<typeof uploadBody>;
const values = z.record(z.string(), z.string());
export const historySchema = z.object({
  next: version.nullable(),
  entries: z.array(
    z.object({
      id: version,
      version,
      at: z.iso.datetime(),
      by: z.string().nullable(),
      before: values,
      after: values,
      previousLabels: values,
      labels: values,
    }),
  ),
});
export const saveBody = z.strictObject({ version, drawing: drawingSchema });
export type SaveBody = z.infer<typeof saveBody>;
export const savedSchema = z.object({ id: z.uuid(), version });
const summarySchema = savedSchema.extend({ fileName: z.string() });
const revisionSchema = z.object({
  number: z.string(),
  title: z.string(),
  trade: z.string(),
  index: z.string(),
  seriesId: z.uuid(),
  status: z.enum(REVISION_STATES),
  updatedAt: z.iso.datetime(),
});
export const listSchema = z.object({
  canEdit: z.boolean(),
  plans: z.array(summarySchema),
  revisions: z.array(revisionSchema.extend({ id: z.uuid(), openCases: z.int() })),
});
const caseSchema = z.object({
  origin: z.uuid(),
  previousId: key,
  label: z.string(),
  action: z.enum(CASE_STATES),
  targetId: key.nullable(),
  note: z.string(),
});
const match = z.strictObject({
  previousId: key,
  action: z.literal("match"),
  targetId: key,
  corrections: z.boolean(),
  link: z.boolean(),
  deviceVersion: version.optional(),
  keepDifferentLink: z.boolean().optional(),
});
const disposition = z.strictObject({ previousId: key, action: z.enum(["defer", "remove"]) });
export const activationBody = z.strictObject({
  previous: identifier,
  version,
  decisions: z.array(z.union([match, disposition])).max(PLAN_LIMITS.positions),
  choices: z
    .array(
      z.strictObject({
        key: text(200),
        select: z.enum(["prior", "revision", "custom"]),
        value: text(2000).optional(),
      }),
    )
    .max(50_000),
});
export type ActivationBody = z.infer<typeof activationBody>;
export const resolveBody = z.strictObject({
  version,
  origin: z.uuid(),
  previousId: key,
  targetId: key.nullable(),
  note: text(500).refine((v) => v.trim().length > 0),
});
export type ResolveBody = z.infer<typeof resolveBody>;
const linkedDevice = z.object({
  id: z.uuid(),
  name: z.string(),
  version,
  controllerId: z.uuid(),
  controllerLetter: z.string(),
  controllerDescription: z.string(),
  buildingGroup: z.int(),
  plantId: z.uuid(),
  plantCode: z.int(),
  plantName: z.string(),
  systemPart: z.string(),
  roomNumber: z.string().nullable(),
  bmk: z.string().nullable(),
  templatePattern: z.string(),
  templateVersion: z.int(),
  projectTemplateId: z.uuid().nullable(),
  objects: z.array(
    z.object({
      id: z.uuid(),
      type: z.enum(BACNET_OBJECT_TYPES),
      address: z.int(),
      objectName: z.string(),
      description: z.string(),
      unit: z.string().nullable(),
      origin: z.string(),
      bmk: z.string().nullable(),
      hwPoints: z.object({ DO: z.int(), AO: z.int(), DI: z.int(), AI: z.int() }),
    }),
  ),
});
export const linksSchema = z.array(
  z.object({
    positionId: key,
    kind: z.enum(["link", "create"]),
    confirmedAt: z.iso.datetime(),
    confirmedBy: z.string().nullable(),
    device: linkedDevice.nullable(),
  }),
);
const site = z.object({
  planId: z.uuid(),
  title: z.string(),
  number: z.string(),
  index: z.string(),
  positionId: key,
  ordinal: version,
  page: version,
  bmk: z.string(),
  label: z.string(),
});
export const portfolioSchema = z.object({
  plans: z.int(),
  positions: z.int(),
  devices: z.int(),
  objects: z.int(),
  unconfirmed: z.int(),
  confirmed: z.object({ DO: z.int(), AO: z.int(), DI: z.int(), AI: z.int() }),
  issues: z.int(),
  total: z.int(),
  occurrences: z.array(
    site.extend({
      deviceId: z.uuid(),
      deviceName: z.string(),
      conflicts: z.array(z.string()),
      signal: z.string(),
      communication: z.string(),
    }),
  ),
});
export const deviceSitesSchema = z.array(
  site.extend({
    projectId: z.uuid(),
    projectName: z.string(),
    status: z.enum(REVISION_STATES),
  }),
);
const pairSchema = z.object({
  previousId: key,
  action: z.enum(["match", "remove", "defer"]),
  targetId: key.optional(),
});
export function previousPositions(log: ReadonlyArray<string>) {
  const [source, ...rows] = log;
  if (!source) {
    return undefined;
  }
  const { id } = identifier.parse(JSON.parse(source));
  const pairs = rows.flatMap((raw) => {
    const part = pairSchema.safeParse(JSON.parse(raw));
    return part.success ? [part.data] : [];
  });
  return { id, pairs };
}
export const detailSchema = summarySchema.extend({
  canEdit: z.boolean(),
  canReadHistory: z.boolean(),
  drawing: drawingSchema,
  links: linksSchema,
  currentLinks: linksSchema.optional(),
  previous: z.object({ id: z.uuid(), pairs: z.array(pairSchema) }).optional(),
  revision: revisionSchema,
  initialDrawing: drawingSchema.nullable(),
  cases: z.array(caseSchema),
});
export const unlinkBody = z.strictObject({ version, positionId: key });
export type UnlinkBody = z.infer<typeof unlinkBody>;
const common = { ...unlinkBody.shape, controllerId: z.uuid() };
export const confirmBody = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("link"),
    deviceId: z.uuid(),
    deviceVersion: version,
    plantId: z.uuid(),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("create"),
    previewKey: z.string().regex(/^[a-f0-9]{64}$/),
    device: createDeviceBody,
  }),
]);
export type ConfirmBody = z.infer<typeof confirmBody>;
export const confirmedSchema = savedSchema.extend({ deviceId: z.uuid() });
