import { z } from "zod";

export const observation = z.strictObject({
  time: z.iso.datetime(),
  webMs: z.int().nonnegative().nullable(),
  apiMs: z.int().nonnegative().nullable(),
});
export type Observation = z.infer<typeof observation>;

const CLOCK = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Zurich",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Die Uhrzeit am Standort bestimmt sowohl die Monatsdatei als auch das Geschäftsfenster. */
export function localMinute(date: Date) {
  return CLOCK.format(date);
}

export function available(sample: Observation) {
  return sample.webMs !== null && sample.apiMs !== null;
}
export function alertChange(wasDown: boolean, sample: Observation) {
  if (!available(sample)) {
    return wasDown ? undefined : "down";
  }
  return wasDown ? "up" : undefined;
}

/** Vollendete Geschäftsminuten. Bei mehreren Messungen derselben Minute zählt jeder Ausfall.
 * Fehlende Proben bleiben sichtbar und dürfen das Ergebnis nie verbessern. */
export function availability(month: string, samples: ReadonlyArray<Observation>, now: Date) {
  const minutes = new Map<string, boolean>();
  for (const value of samples) {
    const key = localMinute(new Date(value.time));
    minutes.set(key, minutes.get(key) !== false && available(value));
  }
  const until = localMinute(now);
  const day = new Date(month + "-01T00:00:00Z");
  let expected = 0;
  let up = 0;
  let down = 0;
  while (day.toISOString().startsWith(month)) {
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) {
      const date = day.toISOString().slice(0, 10);
      for (let index = 7 * 60; index < 19 * 60; index++) {
        const key =
          date +
          " " +
          String(Math.floor(index / 60)).padStart(2, "0") +
          ":" +
          String(index % 60).padStart(2, "0");
        if (key >= until) {
          break;
        }
        expected++;
        const status = minutes.get(key);
        if (status === true) {
          up++;
        } else if (status === false) {
          down++;
        }
      }
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  const missing = expected - up - down;
  const percent = expected === 0 ? null : Number(((100 * up) / expected).toFixed(3));
  return {
    expected,
    up,
    down,
    missing,
    percent,
    targetMet:
      month < until.slice(0, 7) && expected > 0 && missing === 0 && 1000 * up >= 995 * expected,
  };
}

/** Die separate Überwachung hat weder eine Anmeldung noch Zugang zur Datenbank. */
export async function probeEndpoints(
  urls: { readonly web: string; readonly api: string },
  request: (url: string, options: RequestInit) => Promise<Response> = fetch,
): Promise<Observation> {
  async function measure(url: string, check: (body: string) => boolean) {
    const start = performance.now();
    try {
      const response = await request(url, {
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      const content = await response.text();
      return response.status === 200 && check(content)
        ? Math.round(performance.now() - start)
        : null;
    } catch {
      return null;
    }
  }
  const time = new Date().toISOString();
  const [webMs, apiMs] = await Promise.all([
    measure(urls.web, (body) => body.includes('id="root"') && body.includes("/assets/")),
    measure(
      urls.api + "/ready",
      (body) => z.strictObject({ status: z.literal("ok") }).safeParse(JSON.parse(body)).success,
    ),
  ]);
  return { time, webMs, apiMs };
}
