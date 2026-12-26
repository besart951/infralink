import { isUint8Array } from "node:util/types";
import { parentPort } from "node:worker_threads";
// Ein einzelnes Modul statt rund 170 Dateizugriffen pro kurzlebigem Prüfprozess.
import pdfLibrary from "pdf-lib/dist/pdf-lib.min.js";

/** FA-801 · Nur die Seitenzahl verlässt den Worker. Keine Metadaten oder PDF-Inhalte ins Protokoll schreiben. */
async function inspect(input: unknown) {
  if (!isUint8Array(input)) {
    return 0;
  }
  try {
    const document = await pdfLibrary.PDFDocument.load(input, {
      throwOnInvalidObject: true,
      updateMetadata: false,
    });
    for (const page of document.getPages()) {
      const rotation = page.getRotation().angle;
      if (!Number.isFinite(rotation) || rotation % 90 !== 0) {
        return 0;
      }
      for (const box of [page.getMediaBox(), page.getCropBox()]) {
        if (!(
          box.width > 0 &&
          box.height > 0 &&
          Number.isFinite(box.width * box.height) &&
          Number.isFinite(box.x + box.y)
        )) {
          return 0;
        }
      }
    }
    return document.getPageCount();
  } catch {
    return 0;
  }
}
parentPort?.once("message", (bytes: unknown) => {
  void inspect(bytes).then((n) => parentPort?.postMessage(n));
});
parentPort?.postMessage("ready");
