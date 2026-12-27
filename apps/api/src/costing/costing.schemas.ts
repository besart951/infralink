import { z } from "zod";
import {
  COST_BASES,
  IMPORT_PRICE_STATES,
  COST_MODES,
  COST_GROUPS,
  MAX_MONEY,
  MAX_MINUTES,
  OFFER_VIEWS,
  validBook,
} from "@infralink/domain";
const id = z.uuid();
const money = z.int().nonnegative().max(MAX_MONEY);
const percent = z.int().min(0).max(10_000);
const short = z
  .string()
  .trim()
  .max(500)
  .regex(/^[^\p{Cc}]*$/u);
const label = short.min(1).max(150);
const date = z.iso.date();
const count = z.int().min(0).max(1_000_000);
const minutes = z.int().min(1).max(MAX_MINUTES);
const version = z.int().min(0).max(2_147_483_646);
const priceSheet = z
  .strictObject({
    name: label,
    source: short.min(1),
    validFrom: date,
    validUntil: date,
    prices: z
      .array(
        z.strictObject({
          reference: label,
          unit: label.max(30),
          cents: money.nullable(),
          discount: percent,
        }),
      )
      .max(20_000),
    activities: z
      .array(
        z.strictObject({
          name: label,
          basis: z.enum(COST_BASES),
          minutes,
          hourly: money.nullable(),
        }),
      )
      .max(500),
  })
  .refine(validBook);
const imported = z.object({
  row: z.int(),
  status: z.enum(IMPORT_PRICE_STATES),
  cells: z.array(z.string()),
  issue: z.string().nullable(),
});
export const priceImport = z.object({
  name: z.string(),
  source: z.string(),
  validFrom: z.string(),
  validUntil: z.string(),
  version,
  prices: z.array(imported),
  activities: z.array(imported),
  omitted: z.int(),
  issue: z.string().nullable(),
  definition: priceSheet.nullable(),
});
const author = { id, version, by: z.string(), at: z.string() };
export const bookView = z.object({ ...author, definition: priceSheet });
export const publishPrices = z.strictObject({
  firmId: id,
  version,
  confirmed: z.literal(true),
  definition: priceSheet,
});
export type PublishPrices = z.infer<typeof publishPrices>;
const counts = z.strictObject({ device: count, point: count, function: count });
const costInput = z.strictObject({
  mode: z.enum(COST_MODES),
  date,
  includeEstimates: z.boolean(),
  markup: percent,
  reserve: percent,
  margin: z.int().min(0).max(9999),
  amounts: z.array(z.strictObject({ label, cents: money.nullable() })).max(500),
  prices: z
    .array(
      z.strictObject({
        articleId: id,
        cents: money.nullable(),
        discount: percent.nullable(),
        reason: short,
      }),
    )
    .max(20_000),
  work: z
    .array(
      z.strictObject({
        name: label,
        minutes: minutes.nullable(),
        hourly: money.nullable(),
        count: count.nullable(),
        reason: short,
      }),
    )
    .max(500),
});
export const saveCost = z.strictObject({
  firmId: id,
  version,
  name: label,
  input: costInput,
  counts,
  bookId: id.nullable(),
  materialId: id.nullable(),
});
export type SaveCost = z.infer<typeof saveCost>;
const amountLine = z.object({
  label: z.string(),
  quantity: z.int(),
  unit: z.string(),
  group: z.enum(COST_GROUPS),
  key: z.string(),
  cents: z.int().nullable(),
  origin: z.string(),
});
const costResult = z.object({
  lines: z.array(amountLine),
  open: z.array(z.string()),
  material: money,
  labor: money,
  net: money,
  markup: money,
  reserve: z.int(),
  margin: z.int(),
  total: money.nullable(),
});
export const costView = z.object({
  ...saveCost.shape,
  ...author,
  projectName: z.string(),
  result: costResult,
});
const supplement = z.object({ version, title: label, total: money, difference: z.int() });
const document = z.object({
  detail: z.enum(OFFER_VIEWS),
  total: money,
  rows: z.array(
    z.object({
      label: z.string(),
      quantity: z.int().nullable(),
      unit: z.string().nullable(),
      cents: money,
    }),
  ),
});
export const offerView = z.object({
  id,
  title: label,
  version,
  at: z.string(),
  projectName: z.string(),
  companyName: z.string(),
  document,
  supplement: supplement.nullable(),
});
export const releaseOffer = z.strictObject({
  firmId: id,
  title: label,
  version,
  estimateId: id,
  detail: z.enum(OFFER_VIEWS),
  baseId: id.nullable(),
  confirmed: z.literal(true),
});
export type ReleaseOffer = z.infer<typeof releaseOffer>;
const summary = z.object({ id, version, name: z.string() });
export const costingView = z.object({
  project: z.object({ id, name: z.string() }),
  canWrite: z.boolean(),
  firm: z.object({ id, name: z.string() }).nullable(),
  counts: counts.nullable(),
  materials: z.array(summary),
  books: z.array(summary.extend({ validFrom: date, validUntil: date })),
  estimates: z.array(
    summary.extend({
      total: money.nullable(),
      mode: z.enum(COST_MODES),
      at: z.string(),
    }),
  ),
  releases: z.array(z.object({ offerId: id, estimateId: id, by: z.string() })),
  offers: z.array(
    offerView.omit({ document: true }).extend({ total: money, detail: z.enum(OFFER_VIEWS) }),
  ),
});
