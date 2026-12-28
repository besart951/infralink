import type { InstanceOrigin } from "@infralink/domain";
export const originNames = { sps: "SPS", engineering: "Engineering" } satisfies Record<
  InstanceOrigin,
  string
>;
