import { expect, test, vi } from "vite-plus/test";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { wordFile, pdfFile } from "./document.ts";
test("FA-817 T-24 · Word und PDF mit Absätzen, XML-Sonderzeichen und Seitenumbruch wieder öffnen", async () => {
  const lines = [
    { kind: "title", text: "Funktionsbeschrieb" },
    { kind: "heading", text: "Lüftung <Werk> & Test" },
    { kind: "body", text: "Ventil 0 %\nΔT ≤ 2 °C" },
    ...Array.from({ length: 100 }, (_, i) => ({
      kind: "body" as const,
      text: "Referenz " + i + " " + "B015_228_2111_BAA_R03Vtl14_AO01".repeat(4),
    })),
  ] as const;
  const zip = unzipSync(wordFile(lines));
  const read = (key: string) => strFromU8(zip[key] ?? new Uint8Array());
  const doc = new DOMParser().parseFromString(read("word/document.xml"), "application/xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  expect(doc.documentElement.textContent).toContain("Lüftung <Werk> & Test");
  expect(doc.documentElement.textContent).toContain("ΔT ≤ 2 °C");
  expect(doc.documentElement.textContent).toContain("Referenz 99");
  expect(read("word/styles.xml")).toContain("Heading1");
  expect(read("_rels/.rels")).toContain("word/document.xml");
  expect(read("[Content_Types].xml")).toContain("wordprocessingml.document.main+xml");
  expect((await PDFDocument.load(await pdfFile(lines))).getPageCount()).toBeGreaterThan(2);
});

test("Kapitel 6 · Derselbe Fachstand ergibt auch am Folgetag dieselben Word- und PDF-Bytes", async () => {
  const input = [{ kind: "body", text: "Geprüft. 0 %" }] as const;
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-02-01T00:00:00Z"));
    const first = [wordFile(input), await pdfFile(input)];
    vi.setSystemTime(new Date("2026-02-02T00:00:00Z"));
    const second = [wordFile(input), await pdfFile(input)];
    expect(
      first.map(
        (file, i) =>
          file.length === second[i]?.length && file.every((b, n) => b === second[i]?.[n]),
      ),
    ).toEqual([true, true]);
  } finally {
    vi.useRealTimers();
  }
});
