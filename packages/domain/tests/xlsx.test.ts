import { expect, test } from "vite-plus/test";
import { withExcelNormalStyle } from "../src/index.ts";

test("T-03 T-30 · Vorhandene Zellformate bleiben bei wiederholter Ausgabe erhalten", () => {
  const cells = '<cellXfs count="2"><xf/><xf numFmtId="100" applyNumberFormat="1"/></cellXfs>';
  const styles =
    '<styleSheet><numFmts><numFmt numFmtId="100" formatCode="dd.mm.yyyy hh:mm"/></numFmts>' +
    cells +
    "</styleSheet>";
  const result = withExcelNormalStyle(styles);
  expect(result).toContain(cells);
  expect(result).toContain('formatCode="dd.mm.yyyy hh:mm"');
  expect(result).toContain('name="Normal" xfId="0" builtinId="0"');
  expect(withExcelNormalStyle(result)).toBe(result);
  const existing = result.replace('name="Normal"', 'name="Standard"');
  expect(withExcelNormalStyle(existing)).toBe(existing);
});
