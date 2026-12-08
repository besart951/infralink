// Vermerkt im generierten Schema, aus welcher openapi.json es entstand. Der Test in tests/ prüft das,
// damit ein veralteter Client auffällt (ADR 0002).
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const spec = await readFile("openapi.json");
const hash = createHash("sha256").update(spec).digest("hex");
const schema = await readFile("src/schema.ts", "utf8");
await writeFile(
  "src/schema.ts",
  `// Generiert aus openapi.json (sha256 ${hash}). Nicht von Hand ändern: vp run generate\n${schema}`,
);
