import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { SmtpMailer } from "./mail/mailer.ts";
import { alertChange, availability, localMinute, observation, probeEndpoints } from "./monitor.ts";
import { errorCategory } from "./error-category.ts";

const directory = process.env["MONITOR_DATA"] ?? "/data";
const alertFile = join(directory, "alarm");
const origin = z.url({ protocol: /^https$/ }).refine((url) => new URL(url).origin === url);
const settings = z.object({
  WEB_ORIGIN: origin,
  BETTER_AUTH_URL: origin,
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.email(),
  ALERT_TO: z.email(),
});

async function read(file: string) {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return "";
    }
    throw error;
  }
}

async function run() {
  const command = process.argv[2];
  if (command === "report") {
    const month = z
      .string()
      .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/)
      .parse(process.argv[3]);
    const lines = (await read(join(directory, month + ".jsonl"))).split("\n").filter(Boolean);
    const samples = lines.map((line) => observation.parse(JSON.parse(line)));
    process.stdout.write(
      JSON.stringify({ month, ...availability(month, samples, new Date()) }) + "\n",
    );
    return;
  }
  if (command !== "probe") {
    throw new Error("Unbekannter Überwachungsbefehl");
  }
  const env = settings.parse(process.env);
  const sample = await probeEndpoints({ web: env.WEB_ORIGIN, api: env.BETTER_AUTH_URL });
  const month = localMinute(new Date(sample.time)).slice(0, 7);
  const line = JSON.stringify(sample) + "\n";
  await appendFile(join(directory, month + ".jsonl"), line, { mode: 0o600 });
  process.stdout.write(line);
  const change = alertChange((await read(alertFile)) === "down", sample);
  if (change !== undefined) {
    const mailer = new SmtpMailer(
      {
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        user: env.SMTP_USER || undefined,
        password: env.SMTP_PASSWORD || undefined,
      },
      env.SMTP_FROM,
    );
    await mailer.send({
      to: env.ALERT_TO,
      subject:
        change === "down" ? "InfraLink – Dienst ausgefallen" : "InfraLink – wieder erreichbar",
      text: [
        sample.time,
        "Web " + (sample.webMs === null ? "ausgefallen" : sample.webMs + " ms"),
        "API " + (sample.apiMs === null ? "ausgefallen" : sample.apiMs + " ms"),
      ].join("\n"),
    });
    // Bei SMTP-Fehler im nächsten Lauf erneut versuchen.
    await writeFile(alertFile, change, { mode: 0o600 });
  }
}

try {
  await run();
} catch (error) {
  process.stderr.write(
    "Überwachung fehlgeschlagen (" +
      errorCategory(error) +
      "). Konfiguration, Messdatei und SMTP prüfen.\n",
  );
  process.exitCode = 1;
}
