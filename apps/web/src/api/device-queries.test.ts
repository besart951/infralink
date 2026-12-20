import { expect, test } from "vite-plus/test";
import { lockRefreshDelay } from "./device-queries.ts";

test("T-13, FA-706: früheste Sperre nach Ablauf beim Server nachfragen, ohne Sperren pausieren", () => {
  const now = Date.parse("2026-12-14T00:00:00Z");
  const device = (seconds: number) => ({
    lockedBy: {
      userId: "u",
      name: "Test",
      expiresAt: new Date(now + seconds * 1000).toISOString(),
    },
  });
  expect(lockRefreshDelay([{ lockedBy: null }], now)).toBe(false);
  expect(lockRefreshDelay([device(120), device(5)], now)).toBe(5050);
  expect(lockRefreshDelay([device(120)], now)).toBe(120_050);
  expect(lockRefreshDelay([device(-10)], now)).toBe(15_000);
});
