import type { PlanVectors } from "@infralink/domain";
import { PLAN_LIMITS, analyseSchematic, planHeader, ok, err } from "@infralink/domain";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { planVectors } from "./plan-vectors.ts";

GlobalWorkerOptions.workerSrc = workerUrl;

/** FA-801 · Nur die lokal gelesenen Bytes an den selbst ausgelieferten Worker übergeben. */
export function openPdf(bytes: ArrayBuffer) {
  return getDocument({
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    useSystemFonts: true,
    enableXfa: false,
  });
}

export async function inspectPdf(file: File) {
  if (!file.name.toLowerCase().endsWith(".pdf") || !file.size || file.size > PLAN_LIMITS.bytes) {
    return err("Bitte eine PDF-Datei bis 20 MB wählen.");
  }
  const bytes = await file.arrayBuffer();
  if (!new TextDecoder().decode(bytes.slice(0, 5)).startsWith("%PDF-")) {
    return err("Das ist keine gültige PDF-Datei. Bitte ein anderes Dokument wählen.");
  }
  const task = openPdf(bytes);
  try {
    const doc = await task.promise;
    if (doc.numPages > PLAN_LIMITS.pages || doc.numPages < 1) {
      return err("Bitte ein PDF mit 1 bis " + PLAN_LIMITS.pages + " Seiten wählen.");
    }
    const pages: Array<PlanVectors> = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      try {
        pages.push(await planVectors(page));
      } catch {
        pages.push({ texts: [], outlines: [] });
      } finally {
        page.cleanup();
      }
    }
    const drawing = analyseSchematic(pages);
    const manual = pages.flatMap((p, i) =>
      !p.texts.length || !drawing.positions.some((d) => d.page === i + 1) ? [i + 1] : [],
    );
    if (
      drawing.positions.length > PLAN_LIMITS.positions ||
      drawing.rooms.length > PLAN_LIMITS.rooms ||
      drawing.zones.length > PLAN_LIMITS.zones
    ) {
      return err(
        "Zu viele Fundstellen für einen Plan. Bitte die Seiten auf mehrere Dateien verteilen.",
      );
    }
    return ok({ file, drawing, manual, header: planHeader(file.name, pages[0]) });
  } catch {
    return err("PDF nicht lesbar. Bitte eine gültige Datei ohne Passwort wählen.");
  } finally {
    await task.destroy();
  }
}
