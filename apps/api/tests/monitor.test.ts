import { expect, test } from "vite-plus/test";
import { availability, probeEndpoints, alertChange } from "../src/monitor.ts";
import type { Observation } from "../src/monitor.ts";

function sample(time: string, up = true): Observation {
  return { time, apiMs: up ? 141 : null, webMs: 42 };
}

test("#94, Kapitel 7.5 – Zürcher Bürozeiten inkl. Sommerzeit und Monatswechsel", () => {
  // Freitag, 31. Juli. Montag ist im Folgemonat.
  const result = availability(
    "2026-07",
    [
      sample("2026-07-31T04:59:00Z", false),
      sample("2026-07-31T05:00:00Z"),
      sample("2026-07-31T16:59:00Z"),
      sample("2026-07-31T17:00:00Z", false),
      sample("2026-07-11T12:00:00Z", false),
      sample("2026-08-03T05:00:00Z", false),
    ],
    new Date("2026-08-02T03:00:00Z"),
  );
  expect(result).toMatchObject({
    expected: 23 * 720,
    up: 2,
    down: 0,
    missing: 23 * 720 - 2,
    targetMet: false,
  });
});

test("#94 – kein grüner Monat bei Messlücken und kein Doppelzählen einer Minute", () => {
  const samples = [
    sample("2026-12-01T06:00:22Z"),
    sample("2026-12-01T06:00:50Z", false),
    sample("2026-12-01T06:01:05Z"),
  ];
  expect(availability("2026-12", samples, new Date("2026-12-01T06:03:00Z"))).toEqual({
    expected: 3,
    up: 1,
    down: 1,
    missing: 1,
    percent: 33.333,
    targetMet: false,
  });
  const all = Array.from({ length: 200 }, (_, i) =>
    sample(new Date(Date.UTC(2026, 11, 1, 6, i)).toISOString(), i !== 19),
  );
  expect(availability("2026-12", all, new Date("2026-12-01T09:20:00Z"))).toMatchObject({
    percent: 99.5,
    missing: 0,
    targetMet: true,
  });
  expect(availability("2026-12", all.slice(1), new Date("2026-12-01T09:20:00Z")).targetMet).toBe(
    false,
  );
});
test("#94 – Alarm bei Ausfall einer Seite, Entwarnung nur bei vollständiger Erholung", () => {
  const online = sample("2026-11-30T22:01:20Z");
  const failed = { ...online, webMs: null };
  expect(alertChange(false, online)).toBeUndefined();
  expect(alertChange(false, failed)).toBe("down");
  expect(alertChange(true, failed)).toBeUndefined();
  expect(alertChange(true, online)).toBe("up");
});
test("#94 – Login-Seiten, ungültige Bereitschaft und Netzfehler gelten als Ausfall", async () => {
  const urls = { web: "https://app.example.ch", api: "https://api.example.ch" };
  const bad = await probeEndpoints(urls, async () => new Response("Fremde Seite"));
  expect(bad).toMatchObject({ apiMs: null, webMs: null });
  const outage = await probeEndpoints(urls, async () => {
    throw Error("kein Netz");
  });
  expect(outage).toMatchObject({ apiMs: null, webMs: null });
  const good = await probeEndpoints(urls, async (url) =>
    url === urls.api + "/ready"
      ? Response.json({ status: "ok" })
      : new Response('<div id="root"></div><script src="/assets/app.js"></script>'),
  );
  expect(good.apiMs).toBeTypeOf("number");
  expect(good.webMs).toBeTypeOf("number");
});
