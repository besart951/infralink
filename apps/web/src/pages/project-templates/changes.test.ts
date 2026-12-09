import { describe, expect, test } from "vite-plus/test";
import { changeDetails, changeSummary } from "./ProjectTemplatesDialog.tsx";

describe("Unterschiede einer Projektvorlage (PR-18)", () => {
  test("AaaVtlNN · Variante 2 ohne AI01, Stellsignal umbenannt", () => {
    const changes = [
      { kind: "changed" as const, address: "AO01", fields: ["textFix"] },
      { kind: "removed" as const, address: "AI01", fields: [] },
    ];
    expect(changeSummary(changes)).toBe("1 entfernt, 1 geändert");
    expect(changeDetails(changes)).toBe("AO01 geändert (textFix) · AI01 entfernt");
    expect(changeSummary([])).toBe("wie Katalog");
  });
});
