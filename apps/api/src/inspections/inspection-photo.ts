import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { InspectionAnswer } from "@infralink/domain";
import type { SaveInspection } from "./inspections.schemas.ts";

async function decode(jpeg: string) {
  const bytes = Buffer.from(jpeg, "base64");
  if (
    bytes.length > 1_048_576 ||
    bytes.toString("base64") !== jpeg ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes[2] !== 255
  ) {
    return null;
  }
  try {
    // Keine Metadaten, Namen, Miniaturen oder Rohdaten der Kamera archivieren.
    const result = await sharp(bytes, { limitInputPixels: 2048 * 2048, failOn: "warning" })
      .autoOrient()
      .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86 })
      .toBuffer();
    return result.length <= 1_048_576 ? result : null;
  } catch {
    return null;
  }
}
export async function prepareAnswers(body: SaveInspection) {
  const images: Array<{ id: string; content: Buffer }> = [];
  const answers: Array<InspectionAnswer> = [];
  for (const { key, outcome, note, jpeg } of body.changes) {
    let photoId: string | null = null;
    if (jpeg !== null) {
      const content = await decode(jpeg);
      if (content === null) {
        return null;
      }
      photoId = randomUUID();
      images.push({ id: photoId, content });
    }
    answers.push({ key, outcome, note, photoId });
  }
  return { answers, images };
}
