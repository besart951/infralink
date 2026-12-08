import { describe, expect, test } from "vite-plus/test";
import { ApiProblemError, fieldErrors, problemOf, toProblem } from "./problem.ts";

describe("Fehler der API für die Oberfläche (Kapitel 7.3, #33)", () => {
  test("Prüfregel-Befund erscheint am betroffenen Feld mit Klartext und Lösungshinweis", () => {
    const problem = toProblem(422, {
      statusCode: 422,
      code: "PR-08",
      message: "Anlage ungültig",
      findings: [
        {
          rule: "PR-08",
          severity: "blocks-save",
          message: "Anlagecode 211 liegt ausserhalb 1000–9999.",
          hint: "Vierstellig erfassen, z. B. 2111.",
          target: { field: "plantCode" },
        },
      ],
    });
    expect(fieldErrors(problem).get("plantCode")).toBe(
      "PR-08: Anlagecode 211 liegt ausserhalb 1000–9999. Vierstellig erfassen, z. B. 2111.",
    );
  });

  test("unbekannter Fehlerkörper wird zu einer verständlichen Meldung", () => {
    expect(toProblem(502, "<html>Bad Gateway</html>")).toEqual({
      status: 502,
      code: "UNKNOWN",
      message: "Der Server ist gerade nicht erreichbar. Bitte später erneut versuchen.",
      findings: [],
    });
  });

  test("Fehler aus TanStack Query lassen sich wieder als ApiProblem lesen", () => {
    const problem = toProblem(409, { code: "VERSION_CONFLICT", message: "Geändert." });
    expect(problemOf(new ApiProblemError(problem))).toEqual(problem);
    expect(problemOf(new TypeError("Failed to fetch"))).toBeUndefined();
  });
});
