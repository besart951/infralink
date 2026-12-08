import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vite-plus/test";
import { createApiClient } from "../src/index.ts";

const root = new URL("../", import.meta.url);

describe("generierter Client (ADR 0002)", () => {
  test("src/schema.ts ist aus der aktuellen openapi.json generiert", async () => {
    const spec = await readFile(new URL("openapi.json", root));
    const schema = await readFile(new URL("src/schema.ts", root), "utf8");
    const hash = createHash("sha256").update(spec).digest("hex");
    expect(schema.split("\n")[0]).toContain(`sha256 ${hash}`);
  });

  test("Client ruft typisierte Endpunkte auf", async () => {
    const calls: Array<string> = [];
    const fakeFetch: typeof fetch = async (input) => {
      calls.push(new Request(input).url);
      return new Response(JSON.stringify({ status: "ok" }), {
        headers: { "content-type": "application/json" },
      });
    };
    const client = createApiClient("http://api.test", fakeFetch);
    const { response } = await client.GET("/health");
    expect(response.status).toBe(200);
    expect(calls).toEqual(["http://api.test/health"]);
  });
});
