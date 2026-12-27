import { strFromU8, unzipSync } from "fflate";
import { expect } from "vite-plus/test";

/** T-30 · Das integrierte Format «Normal» verweist auf die erste Formatvorlage. */
export function expectNormalExcelStyle(bytes: Uint8Array) {
  const xml = strFromU8(unzipSync(bytes)["xl/styles.xml"] ?? new Uint8Array());
  const normal = xml.match(/<cellStyle\b[^>]*\bname="Normal"[^>]*>/)?.[0];
  expect(normal).toContain('builtinId="0"');
  expect(normal).toContain('xfId="0"');
  expect(xml).toContain("<cellStyleXfs ");
}
