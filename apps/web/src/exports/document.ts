import { strToU8, zipSync } from "fflate";
import { PDFDocument, StandardFonts } from "pdf-lib";
import type { PDFFont, PDFImage } from "pdf-lib";
export type Paragraph = { kind: "title" | "heading" | "label" | "body"; text: string };
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const relations = "http://schemas.openxmlformats.org/package/2006/relationships";
const types = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
function relationship(target: string, kind: string) {
  return strToU8(
    xml +
      '<Relationships xmlns="' +
      relations +
      '"><Relationship Id="rId1" Type="' +
      types +
      kind +
      '" Target="' +
      target +
      '"/></Relationships>',
  );
}
function paragraphStyle(
  id: string,
  name: string,
  size: number,
  before: number,
  after: number,
  outline = false,
) {
  return (
    '<w:style w:type="paragraph" w:styleId="' +
    id +
    '"' +
    (id === "Normal" ? ' w:default="1"' : "") +
    '><w:name w:val="' +
    name +
    '"/>' +
    (id === "Normal" ? "" : '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>') +
    "<w:pPr>" +
    (id === "Normal" ? "" : "<w:keepNext/><w:keepLines/>") +
    '<w:spacing w:before="' +
    before +
    '" w:after="' +
    after +
    '" w:line="264" w:lineRule="auto"/>' +
    (outline ? '<w:outlineLvl w:val="0"/>' : "") +
    "</w:pPr>" +
    '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>' +
    (id === "Normal" ? "" : "<w:b/>") +
    '<w:color w:val="000000"/><w:sz w:val="' +
    size +
    '"/><w:lang w:val="de-CH"/></w:rPr></w:style>'
  );
}
const styles = { title: "Title", heading: "Heading1", body: "Normal", label: "StrongLabel" };
function paragraph({ kind, text }: Paragraph) {
  const inner = text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
  return (
    '<w:p><w:pPr><w:pStyle w:val="' +
    styles[kind] +
    '"/></w:pPr><w:r><w:t xml:space="preserve">' +
    inner +
    "</w:t></w:r></w:p>"
  );
}
/** FA-817 · Editierbare Absätze, kein HTML-Import, keine Makros und keine externen Verweise. */
export function wordFile(lines: ReadonlyArray<Paragraph>) {
  const parts = {
    "[Content_Types].xml": strToU8(
      xml +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    ),
    "_rels/.rels": relationship("word/document.xml", "officeDocument"),
    "word/_rels/document.xml.rels": relationship("styles.xml", "styles"),
    "word/styles.xml": strToU8(
      xml +
        '<w:styles xmlns:w="' +
        word +
        '">' +
        paragraphStyle("Normal", "Normal", 24, 0, 120) +
        paragraphStyle("Title", "Title", 36, 0, 120) +
        paragraphStyle("Heading1", "heading 1", 30, 240, 120, true) +
        paragraphStyle("StrongLabel", "Feld", 24, 80, 30) +
        "</w:styles>",
    ),
    "word/document.xml": strToU8(
      xml +
        '<w:document xmlns:w="' +
        word +
        '"><w:body>' +
        lines.map(paragraph).join("") +
        '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>',
    ),
  };
  return zipSync(parts, { mtime: new Date(2000, 0, 1, 0, 0, 0) });
}

const pageWidth = 612,
  pageHeight = 792,
  margin = 72;
type Glyph = { text: string; font: PDFFont | null; width: number };
/** Sonderzeichen ausserhalb der Standardfonts bleiben als lokales Schriftbild erhalten. */
async function fallback(doc: PDFDocument, text: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Schriftzeichen konnte nicht dargestellt werden.");
  }
  ctx.font = '64px "Times New Roman", serif';
  ctx.textAlign = "center";
  ctx.fillText(text, 48, 72, 88);
  return doc.embedPng(canvas.toDataURL("image/png"));
}
function wrap(text: string, size: number, main: PDFFont, symbol: PDFFont) {
  const regular = new Set(main.getCharacterSet()),
    special = new Set(symbol.getCharacterSet());
  const max = pageWidth - 2 * margin;
  const result: Array<Array<Glyph>> = [];
  for (const para of text.replaceAll("\t", "    ").split(/\r?\n/)) {
    let line: Array<Glyph> = [],
      width = 0;
    for (const part of para.split(/(\s+)/u)) {
      const glyphs = Array.from(part, (c) => {
        const code = c.codePointAt(0) ?? 0;
        const font = regular.has(code) ? main : special.has(code) ? symbol : null;
        return { text: c, font, width: font ? font.widthOfTextAtSize(c, size) : size * 1.5 };
      });
      if (width && width + glyphs.reduce((n, g) => n + g.width, 0) > max) {
        result.push(line);
        line = [];
        width = 0;
      }
      if (!width && !part.trim()) {
        continue;
      }
      for (const g of glyphs) {
        if (width + g.width > max) {
          result.push(line);
          line = [];
          width = 0;
        }
        const last = line.at(-1);
        if (last && g.font && g.font === last.font) {
          last.text += g.text;
          last.width += g.width;
        } else {
          line.push(g);
        }
        width += g.width;
      }
    }
    result.push(line);
  }
  return result;
}

export async function pdfFile(lines: ReadonlyArray<Paragraph>) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.TimesRoman),
    bold = await doc.embedFont(StandardFonts.TimesRomanBold),
    symbol = await doc.embedFont(StandardFonts.Symbol);
  const images = new Map<string, PDFImage>();
  const sizes = { title: 18, heading: 15, body: 12, label: 12 };
  let page = doc.addPage([pageWidth, pageHeight]),
    y = pageHeight - margin;
  for (const { kind, text } of lines) {
    const size = sizes[kind],
      leading = size * 1.2;
    const runs = wrap(text, size, kind === "body" ? font : bold, symbol);
    y -= kind === "heading" ? 12 : kind === "label" ? 4 : 0;
    for (const [i, run] of runs.entries()) {
      const keep =
        i === 0 && kind !== "body" ? Math.min(runs.length + 1, 4) * leading + 6 : leading;
      if (y - margin < keep) {
        page = doc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
      }
      let x = margin;
      y -= leading;
      for (const glyph of run) {
        if (glyph.font) {
          page.drawText(glyph.text, { x, y, size, font: glyph.font });
        } else {
          const image = images.get(glyph.text) ?? (await fallback(doc, glyph.text));
          images.set(glyph.text, image);
          page.drawImage(image, { x, y: y - size * 0.38, width: glyph.width, height: size * 1.5 });
        }
        x += glyph.width;
      }
    }
    y -= kind === "label" ? 1.5 : 6;
  }
  for (const [n, p] of doc.getPages().entries()) {
    const number = String(n + 1);
    p.drawText(number, {
      font,
      size: 10,
      x: (pageWidth - font.widthOfTextAtSize(number, 10)) / 2,
      y: 36,
    });
  }
  return doc.save();
}
