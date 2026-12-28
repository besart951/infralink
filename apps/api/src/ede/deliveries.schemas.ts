import { BACNET_OBJECT_TYPES, INSTANCE_ORIGINS } from "@infralink/domain";
import { z } from "zod";

const checksum = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.object({ number: z.int().nonnegative(), name: z.string() }).nullable();
const stamp = z.object({ author: z.string(), createdAt: z.iso.datetime() });
const format = z.object({
  layout: z.string(),
  edition: z.int().positive(),
  encoding: z.string(),
  delimiter: z.string(),
  status: z.literal("proposal"),
});
const source = z.object({
  version: z.int(),
  revision: z.string(),
  kind: z.enum(INSTANCE_ORIGINS),
  checksum,
});
const file = z.object({ name: z.string(), checksum, bytes: z.int().nonnegative() });
const controller = z.object({ controller: z.string(), deviceInstance: z.int(), format, revision });
export const prepareDelivery = z.strictObject({ previous: z.int().min(0).max(2_147_483_646) });
export const approveDelivery = z.strictObject({ checksum, confirm: z.literal(true) });
export const deliveryHeader = controller.extend({
  ...stamp.shape,
  version: z.int(),
  checksum,
  count: z.int(),
  files: z.array(file),
  approval: stamp.nullable(),
});
export const deliveriesOverview = controller.extend({
  canPrepare: z.boolean(),
  canRelease: z.boolean(),
  confirmed: z.int(),
  total: z.int(),
  deliveries: z.array(deliveryHeader),
});
export const deliveryDetails = deliveryHeader.extend({
  sources: z.array(source),
  assignments: z.array(
    z.object({
      objectName: z.string(),
      type: z.enum(BACNET_OBJECT_TYPES),
      instanceNumber: z.int(),
      unitCode: z.int().nullable(),
      stateTexts: z.array(z.string()),
      importVersion: z.int(),
    }),
  ),
});
