import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import type { FindingDto, ReviewStateDto } from "../../api/review-queries.ts";
import { ReviewFindings } from "./ReviewFindings.tsx";

afterEach(cleanup);
const device = { id: "d1", name: "B015_228_2111_BAA_R03Vtl14", projectTemplateId: "pt1" };
const target = {
  fieldDevice: device.name,
  objectName: device.name + "_AO01",
  field: "notificationClass",
};
const findings: ReadonlyArray<FindingDto> = [
  {
    rule: "PR-14",
    severity: "blocks-save",
    target,
    message: "Meldeklasse fehlt in B3.",
    hint: "Meldeklasse auswählen.",
  },
  {
    rule: "PR-18",
    severity: "warning",
    target,
    message: "Abweichende Meldeklasse.",
    hint: "Einzeln prüfen.",
  },
  {
    rule: "PR-19",
    severity: "hint",
    target: { fieldDevice: "B015_228_2111_BAA_R03Vtl15" },
    message: "Vorlage veraltet.",
    hint: "Stand prüfen.",
  },
  {
    rule: "PR-17",
    severity: "blocks-submit-phase-5",
    target: { controller: "BAA" },
    message: "Standort fehlt.",
    hint: "Standort ergänzen.",
  },
];
function select(label: string, value: string) {
  fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value } });
}
function createView() {
  const onOpen = vi.fn();
  const view = (away: boolean, items: ReadonlyArray<FindingDto>) => (
    <main className="app-main">
      <ReviewFindings
        findings={items}
        devices={[device]}
        away={away}
        templates={[]}
        onOpen={onOpen}
        renderTemplate={() => null}
      />
    </main>
  );
  return { view, onOpen };
}

test("FA-554: Filter kombinieren, Objekt öffnen und nach Korrektur mit neuem Zähler zurückkehren", () => {
  const { view, onOpen } = createView();
  const result = render(view(false, findings));
  select("Schweregrad", "blocking");
  expect(screen.getByRole("status").textContent).toContain("2 von 4 Befunden");
  select("Feldgerät", device.name);
  select("Regel", "PR-14");
  const button = screen.getByRole("button", { name: /Objekt öffnen/ });
  const main = screen.getByRole("main");
  main.scrollTop = 432;
  fireEvent.click(button);
  expect(onOpen).toHaveBeenCalledWith({
    deviceId: "d1",
    objectName: target.objectName,
    field: "notificationClass",
  });
  result.rerender(view(true, findings));
  main.scrollTop = 0;
  result.rerender(view(false, findings));
  expect(document.activeElement).toBe(button);
  expect(main.scrollTop).toBe(432);
  fireEvent.click(button);
  result.rerender(view(true, findings.slice(1)));
  result.rerender(view(false, findings.slice(1)));
  expect(document.activeElement).toBe(screen.getByRole("region", { name: "Befunde" }));
  expect(screen.getByText("Keine passenden Befunde")).toBeDefined();
  expect(screen.getByRole("status").textContent).toContain("0 von 3 Befunden");
  fireEvent.click(screen.getByRole("button", { name: "Befundfilter zurücksetzen" }));
  select("Schweregrad", "hint");
  expect(screen.getByText("Vorlage veraltet.")).toBeDefined();
  expect(screen.queryByRole("button", { name: /öffnen/ })).toBeNull();
});
test("FA-554: Nach Wegfall des ersten Befunds bleibt der nächste per Tastatur erreichbar", () => {
  const { view } = createView();
  const result = render(view(false, findings));
  fireEvent.click(screen.getByRole("button", { name: /Objekt öffnen .*PR-14/ }));
  result.rerender(view(true, findings));
  result.rerender(view(false, findings.slice(1)));
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: /Objekt öffnen .*PR-18/ }),
  );
});

test("PR-18: Zugehörige Variante öffnen und zum gefilterten Befund zurückkehren", () => {
  const template: ReviewStateDto["projectTemplates"][number] = {
    id: "pt1",
    version: 1,
    projectId: "p1",
    pattern: "AaaVtlNN",
    variant: 2,
    label: "Variante 2",
    title: "Ventil",
    category: "Ventil",
    systemPart: "Aaa",
    apparatus: "Vtl",
    position: "NN",
    revision: 1,
    baseVersion: 1,
    status: "open",
    confirmedAt: null,
    confirmedRevision: null,
    b4RequestId: null,
    deviceCount: 5,
    olderDeviceCount: 0,
    objects: [],
    changes: [],
    latestBase: null,
  };
  render(
    <ReviewFindings
      findings={findings}
      devices={[device]}
      templates={[template]}
      away={false}
      onOpen={undefined}
      renderTemplate={(item) => <p>{item.label}</p>}
    />,
  );
  select("Schweregrad", "warning");
  const button = screen.getByRole("button", { name: /Variante öffnen/ });
  fireEvent.click(button);
  expect(screen.getByText("Variante 2")).toBeDefined();
  const back = screen.getByRole("button", { name: "Zurück zum Prüfbericht" });
  expect(document.activeElement).toBe(back);
  fireEvent.click(back);
  expect(document.activeElement).toBe(button);
  expect(screen.getByRole("status").textContent).toContain("1 von 4 Befunden");
});
