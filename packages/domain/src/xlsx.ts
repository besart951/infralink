/**
 * T-30 · Bei den von write-excel-file erzeugten Formatlisten fehlt die
 * integrierte Formatvorlage «Normal». Zell- und Datumsformate bleiben erhalten.
 * Nur für die eigene Ausgabe, niemals für hochgeladene Arbeitsmappen.
 */
export function withExcelNormalStyle(styles: string): string {
  if (styles.includes("<cellStyleXfs") || styles.includes("<cellStyles")) {
    return styles;
  }
  return styles.replace(
    /<cellXfs\b[^>]*>[\s\S]*?<\/cellXfs>/,
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '$&<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
  );
}
