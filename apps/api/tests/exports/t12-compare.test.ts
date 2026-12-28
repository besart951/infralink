import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";
import { compareT12 } from "./t12-compare.ts";

const sensor = {
  type: "AI",
  instanceNumber: 1,
  objectName: "B015_228_2111_AAA_R03Tem01_AI01",
  stateTexts: [],
  unitCode: 62,
};
const mode = {
  type: "MV",
  instanceNumber: 1,
  objectName: "B015_228_2111_AAA_R03Vtl01_MV01",
  stateTexts: ["Aus", "Kühlen", "Heizen"],
  unitCode: null,
};
const source = { controller: "AAA", deviceInstance: 1_501_227, objects: [sensor, mode] };

test("T-12: Gleiche Instanz in verschiedenen Typen und geänderte Reihenfolge sind zulässig", () => {
  expect(compareT12(source, { ...source, objects: [mode, sensor] })).toEqual({
    ok: true,
    expected: 2,
    actual: 2,
    missing: 0,
    extra: 0,
    names: 0,
    stateTexts: 0,
    units: 0,
  });
});

test("T-12: Fehlendes und zusätzliches Objekt trotz gleicher Gesamtzahl erkennen", () => {
  const changed = { ...sensor, instanceNumber: 2 };
  expect(compareT12(source, { ...source, objects: [changed, mode] })).toMatchObject({
    ok: false,
    expected: 2,
    actual: 2,
    missing: 1,
    extra: 1,
  });
  expect(compareT12(source, { ...source, objects: [sensor] })).toMatchObject({
    ok: false,
    expected: 2,
    actual: 1,
    missing: 1,
    extra: 0,
  });
});

test("T-12: Texte in Zustandsreihenfolge, Namen und Einheit exakt und anonym vergleichen", () => {
  const target = {
    ...source,
    objects: [
      { ...sensor, unitCode: null, objectName: sensor.objectName.toLowerCase() },
      { ...mode, stateTexts: ["Aus", "Heizen", "Kühlen"] },
    ],
  };
  expect(compareT12(source, target)).toEqual({
    ok: false,
    expected: 2,
    actual: 2,
    missing: 0,
    extra: 0,
    names: 1,
    stateTexts: 1,
    units: 1,
  });
});

test("T-12, PR-12: Ungültige oder mehrdeutige Auszüge auf beiden Seiten ablehnen", () => {
  const empty = { ...source, objects: [] };
  expect(compareT12(empty, source)).toEqual({ ok: false, error: "INVALID_SOURCE" });
  // FA-825 · Ein leerer, identifizierter GMS-Bestand ist ein vollständiger Fehlbestand.
  expect(compareT12(source, empty)).toEqual({
    ok: false,
    expected: 2,
    actual: 0,
    missing: 2,
    extra: 0,
    names: 0,
    units: 0,
    stateTexts: 0,
  });
  for (const objects of [
    [sensor, { ...sensor, objectName: "Anderer Name" }],
    [sensor, { ...mode, objectName: sensor.objectName }],
    [{ ...sensor, instanceNumber: null }],
    [{ ...sensor, instanceNumber: 4_194_303 }],
    [{ ...mode, stateTexts: undefined }],
    [{ ...sensor, unitCode: "62" }],
  ]) {
    const bad = { ...source, objects };
    expect(compareT12(bad, source)).toEqual({ ok: false, error: "INVALID_SOURCE" });
    expect(compareT12(source, bad)).toEqual({ ok: false, error: "INVALID_TARGET" });
  }
  expect(compareT12(source, { ...source, controller: "BAA" })).toEqual({
    ok: false,
    error: "INVALID_TARGET",
  });
  expect(compareT12(source, { ...source, deviceInstance: 1 })).toEqual({
    ok: false,
    error: "DEVICE_MISMATCH",
  });
});

test("T-12: CLI meldet Vergleich, Abweichung und dieselbe Datei mit korrektem Exitcode", async () => {
  const dir = await mkdtemp(join(tmpdir(), "infralink-t12-"));
  try {
    const input = join(dir, "quelle.json");
    const output = join(dir, "ziel.json");
    const cli = fileURLToPath(new URL("./t12-cli.ts", import.meta.url));
    const run = (target: string) =>
      spawnSync(process.execPath, [cli, input, target], { encoding: "utf8" });
    await writeFile(input, JSON.stringify(source));
    await writeFile(output, JSON.stringify({ ...source, objects: [mode, sensor] }));
    const equal = run(output);
    expect(equal.status).toBe(0);
    expect(equal.stdout).toContain('"ok":true');
    await writeFile(output, JSON.stringify({ ...source, objects: [sensor] }));
    const mismatch = run(output);
    expect(mismatch.status).toBe(1);
    expect(mismatch.stdout).toContain('"missing":1');
    await writeFile(output, JSON.stringify({ ...source, objects: [] }));
    const empty = run(output);
    expect(empty.status).toBe(1);
    expect(empty.stdout).toContain('"missing":2');
    const same = run(input);
    expect(same.status).toBe(1);
    expect(same.stdout).toContain("SAME_FILE");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
