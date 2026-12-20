import type TestAgent from "supertest/lib/agent.js";
import { expect } from "vite-plus/test";
import type { z } from "zod";
import { exportJobSchema } from "../../src/exports/exports.schemas.ts";
import type { Harness } from "./harness.ts";

type Job = z.infer<typeof exportJobSchema>;

export async function exportCabinet(
  h: Harness,
  owner: TestAgent,
  cabinet: string,
  kind: "b5-xlsx" | "b5-reference" = "b5-xlsx",
) {
  const requested = await h.call(owner, "post", "/cabinets/" + cabinet + "/exports", {
    kind,
  });
  expect(requested.status).toBe(201);
  const job = await finished(h, owner, exportJobSchema.parse(requested.body), 1200);
  expect(job.status).toBe("done");
  return (await download(h, owner, job)).content;
}

export async function finished(
  h: Harness,
  agent: TestAgent,
  job: Job,
  attempts = 100,
): Promise<Job> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const current = exportJobSchema.parse(
      (await h.call(agent, "get", `/export-jobs/${job.id}`)).body,
    );
    if (current.status === "done" || current.status === "failed") {
      return current;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
  }
  throw new Error("Exportauftrag nicht fertig");
}

export async function download(
  h: Harness,
  agent: TestAgent,
  job: Job,
): Promise<{ type: string; disposition: string; content: Buffer }> {
  const response = await agent
    .get(`/export-jobs/${job.id}/file`)
    .set("X-Tenant-Id", h.tenant)
    .buffer(true)
    .parse((res, callback) => {
      const chunks: Array<Buffer> = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => callback(null, Buffer.concat(chunks)));
    });
  expect(response.status).toBe(200);
  const content: unknown = response.body;
  if (!Buffer.isBuffer(content)) {
    throw new Error("keine Datei");
  }
  return {
    type: String(response.headers["content-type"]),
    disposition: String(response.headers["content-disposition"]),
    content,
  };
}
