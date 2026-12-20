import { unzipSync } from "fflate";
import { expect } from "vite-plus/test";
import type TestAgent from "supertest/lib/agent.js";
import { exportJobSchema } from "../../src/exports/exports.schemas.ts";
import type { Harness } from "../support/harness.ts";
import { download, finished } from "../support/export-job.ts";

// Unabhängiger Leser für die eigene Prüfausgabe. Keine externen Dateien im CI-Test.
function csv(data: Uint8Array | undefined) {
  if (!data) {
    throw new Error("T-12: CSV fehlt");
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  const field = /(?:"((?:[^"]|"")*)"|([^";\r\n]*))(;|\r\n)/y;
  const rows: Array<Array<string>> = [];
  let row: Array<string> = [];
  while (field.lastIndex < text.length) {
    const match = field.exec(text);
    if (!match) {
      throw new Error("T-12: CSV-Feld ungültig");
    }
    row.push(match[1]?.replaceAll('""', '"') ?? match[2] ?? "");
    if (match[3] === "\r\n") {
      rows.push(row);
      row = [];
    }
  }
  expect(row.length).toBe(0);
  expect(rows.length).toBeGreaterThanOrEqual(2);
  expect(rows.every((cells) => cells.length === rows[0]?.length)).toBe(true);
  return rows;
}

export function auditEde(content: Buffer, ga: string) {
  const files = unzipSync(content);
  const table = (kind: string) => csv(files[ga + "_" + kind + ".csv"]);
  expect(Object.keys(files).length).toBe(4);
  const data = table("EDE");
  expect(data[0]).toHaveLength(17);
  expect(data[5]?.[1]).toBe("2.3");
  const rows = data.slice(8);
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((row) => row[0] === row[2] && row.slice(0, 5).every(Boolean))).toBe(true);
  expect(new Set(rows.map((row) => row[1])).size).toBe(1);
  expect(new Set(rows.map((row) => row[2])).size).toBe(rows.length);
  expect(new Set(rows.map((row) => row[3] + "/" + row[4])).size).toBe(rows.length);
  const references = (kind: string, column: number) => {
    const mapping = table(kind).slice(2);
    const keys = new Set(mapping.map((cells) => cells[0]));
    expect(keys.size).toBe(mapping.length);
    const ids = rows.map((row) => row[column]).filter(Boolean);
    expect(new Set(ids)).toEqual(keys);
    return ids.length;
  };
  return {
    controller: ga,
    objects: references("ObjTypes", 3),
    states: references("StateTexts", 13),
    units: references("Units", 14),
    limits: rows.filter((row) => row[11] && row[12]).length,
  };
}

export async function auditEdeExports(h: Harness, owner: TestAgent, cabinet: string) {
  const controllers = await h.database.admin.query<{ id: string; letter: string }>(
    "select id,letter from sps_controller where control_cabinet_id=$1 order by letter",
    [cabinet],
  );
  const results = [];
  for (const { id, letter } of controllers.rows) {
    const request = await h.call(owner, "post", "/controllers/" + id + "/exports", {
      kind: "controller-ede",
    });
    expect(request.status).toBe(201);
    const job = await finished(h, owner, exportJobSchema.parse(request.body));
    expect(job.status).toBe("done");
    const file = await download(h, owner, job);
    results.push(auditEde(file.content, letter + "AA"));
  }
  return results;
}
