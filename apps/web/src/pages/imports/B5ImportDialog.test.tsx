import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../../feedback/toaster.tsx";
import { B5ImportDialog } from "./B5ImportDialog.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
}
function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
}

const fileName = "B015_228_2111_BAA_R01Vtl13_BO02";
const targetName = "B015_228_2111_BAA_R02Vtl13_BO02";

test("T-03: Beide Namen vor der Übernahme anzeigen und Bestätigung bei neuer Vorschau zurücksetzen", async () => {
  const report = {
    checksum: "abc",
    b4: { unknownRows: 34, unknownDevices: 33, missingPlant: 1 },
    cabinet: "228 1111 00",
    catalogVersion: { label: "V1" },
    controllers: [],
    variants: [
      {
        label: "Variante",
        pattern: "AaaVtlNN",
        exists: true,
        newApparatus: true,
        deviceCount: 1,
        objectCount: 1,
      },
    ],
    structure: [],
    roomProposals: [],
    issues: [],
    blockers: [],
    applied: null,
    objectCount: 1,
    devices: [
      {
        name: "R02Vtl13",
        gaDevice: "BAA",
        status: "new",
        template: "AaaVtlNN",
        note: null,
        version: null,
        lockedBy: null,
        differences: [
          {
            key: fileName + "|objectName",
            field: "objectName",
            file: fileName,
            infralink: targetName,
            selectable: false,
          },
        ],
      },
    ],
  };
  const send = vi.fn(async () => Response.json(report));
  vi.stubGlobal("fetch", send);
  const { input, check } = mountImport();
  fireEvent.change(input, { target: { files: [new File(["test"], "a.xlsx")] } });
  fireEvent.click(check);
  const group = await screen.findByRole("group", { name: /Abweichende Objektnamen/ });
  expect(screen.getByText("34 Excel-Zeilen · 33 Feldgeräte")).toBeDefined();
  expect(screen.getByText("Ohne Anlagecode:")).toBeDefined();
  expect(screen.getByText("0 neu · 1 ohne Basisvorlage")).toBeDefined();
  expect(screen.getByText("vorhanden, ohne Basisvorlage")).toBeDefined();
  expect(within(group).getByText(fileName)).toBeDefined();
  expect(within(group).getByText(targetName)).toBeDefined();
  const apply = screen.getByRole<HTMLButtonElement>("button", { name: "Übernehmen" });
  expect(apply.disabled).toBe(true);
  // T-03 #236 · Die Einzelwahl ist unabhängig von einer Bestätigung der Zielnamen.
  const skip = within(group).getByRole<HTMLInputElement>("radio", { name: /auslassen/ });
  const accept = within(group).getByRole<HTMLInputElement>("radio", {
    name: /Zielnamen übernehmen/,
  });
  expect(skip.checked || accept.checked).toBe(false);
  fireEvent.click(skip);
  expect(apply.disabled).toBe(false);
  expect(accept.checked).toBe(false);
  fireEvent.click(accept);
  expect(skip.checked).toBe(false);
  expect(apply.disabled).toBe(false);
  fireEvent.change(input, { target: { files: [new File(["test2"], "b.xlsx")] } });
  expect(screen.queryByRole("button", { name: "Übernehmen" })).toBeNull();
  fireEvent.click(check);
  expect(
    (await screen.findByRole<HTMLButtonElement>("button", { name: "Übernehmen" })).disabled,
  ).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
});

function mountImport() {
  HTMLDialogElement.prototype.showModal ??= showModal;
  HTMLDialogElement.prototype.close ??= close;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toaster>
        <B5ImportDialog
          tenantId="t1"
          project={{ id: "p1", name: "Test" }}
          onClose={() => undefined}
        />
      </Toaster>
    </QueryClientProvider>,
  );
  const input = screen.getByLabelText(/B5-Datei/);
  const check = screen.getByRole("button", { name: "Prüfen" });
  return { input, check };
}

test("FA-207, 6.2: Sperre klar anzeigen und VLAN-Einzelwahl nur für die geprüfte Datei halten", async () => {
  const report = {
    checksum: "abc",
    b4: { unknownRows: 0, unknownDevices: 0, missingPlant: 0 },
    cabinet: "228 1111 00",
    catalogVersion: { label: "V1" },
    controllers: [],
    variants: [],
    structure: [],
    roomProposals: [],
    issues: [],
    blockers: [],
    devices: [],
    applied: null,
    objectCount: 0,
  };
  const valid = {
    ...report,
    controllers: [
      {
        gaDevice: "BAA",
        exists: true,
        version: 3,
        differences: [
          { key: "BAA|vlan", field: "vlan", selectable: true, file: "4094", infralink: "1" },
          {
            key: "BAA|description",
            field: "description",
            selectable: false,
            file: "",
            infralink: "Zuluft West",
          },
        ],
      },
    ],
  };
  const send = vi
    .fn(async () => Response.json(valid))
    .mockResolvedValueOnce(Response.json({ ...report, blockers: ["VLAN-ID ungültig"] }));
  vi.stubGlobal("fetch", send);
  const { input, check } = mountImport();
  function preview(name: string) {
    fireEvent.change(input, { target: { files: [new File(["test"], name)] } });
    fireEvent.click(check);
  }
  preview("gesperrt.xlsx");
  expect(await screen.findByText("VLAN-ID ungültig")).toBeDefined();
  expect(screen.queryByText(/0 Fehler/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Übernehmen" })).toBeNull();
  expect(check.classList.contains("il-btn-primary")).toBe(true);
  preview("vlan.xlsx");
  const group = await screen.findByRole("group", { name: /BAA VLAN-ID/ });
  expect(check.classList.contains("il-btn-primary")).toBe(false);
  expect(
    screen.getByRole("button", { name: "Übernehmen" }).classList.contains("il-btn-primary"),
  ).toBe(true);
  expect(screen.getByText(/SPS-Beschreibung/)).toBeTruthy();
  expect(screen.queryByText(/folgt aus den Texten/)).toBeNull();
  expect(
    within(group).getByRole<HTMLInputElement>("radio", { name: "InfraLink «1»" }).checked,
  ).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: "Datei übernehmen" }));
  expect(within(group).getByRole<HTMLInputElement>("radio", { name: "Datei «4094»" }).checked).toBe(
    true,
  );
  preview("weitere.xlsx");
  expect(
    (await screen.findByRole<HTMLInputElement>("radio", { name: "InfraLink «1»" })).checked,
  ).toBe(true);
});

const controllerPreview = (version: number) => ({
  checksum: "123",
  b4: { unknownRows: 0, unknownDevices: 0, missingPlant: 0 },
  cabinet: "228 1111 00",
  catalogVersion: { label: "V1" },
  controllers: [
    {
      gaDevice: "AAA",
      version,
      exists: true,
      differences: [
        { key: "AAA|vlan", field: "vlan", selectable: true, file: "4094", infralink: "1" },
      ],
    },
  ],
  variants: [],
  structure: [],
  roomProposals: [],
  issues: [],
  blockers: [],
  devices: [],
  applied: null,
  objectCount: 0,
});

test("FA-208, FA-708: nach einem Versionskonflikt Datei behalten und mit neuer Vorschau fortfahren", async () => {
  const message = "Controller AAA wurde seit der Vorschau geändert. Datei erneut prüfen.";
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json(controllerPreview(6)))
    .mockResolvedValueOnce(
      Response.json({ code: "APPLY_FAILED", message, statusCode: 409 }, { status: 409 }),
    )
    .mockResolvedValueOnce(Response.json(controllerPreview(7)));
  vi.stubGlobal("fetch", send);
  const { input, check } = mountImport();
  fireEvent.change(input, { target: { files: [new File(["test"], "stand.xlsx")] } });
  fireEvent.click(check);
  fireEvent.click(await screen.findByRole("radio", { name: "Datei übernehmen" }));
  fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
  expect((await screen.findByRole("alert")).textContent).toContain(message);
  expect(screen.queryByRole("button", { name: "Übernehmen" })).toBeNull();
  expect(document.activeElement).toBe(check);
  fireEvent.click(check);
  expect(
    (await screen.findByRole<HTMLInputElement>("radio", { name: "InfraLink «1»" })).checked,
  ).toBe(true);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(send).toHaveBeenCalledTimes(3);
});

test("FA-210 #232 – eine Raumnummer einzeln bestätigen, allgemeine Dateiwahl und neue Vorschau getrennt halten", async () => {
  const report = {
    ...controllerPreview(1),
    roomProposals: [
      { key: "2111 R10", number: "1-166", devices: 12, texts: ["1-166", "Zuluft 1-166"] },
      { key: "2111 Z02", number: null, devices: 10, texts: ["Abluft G0 Zone 1, 2 & 3"] },
    ],
  };
  const send = vi.fn(async () => Response.json(report));
  vi.stubGlobal("fetch", send);
  const { input, check } = mountImport();
  fireEvent.change(input, { target: { files: [new File(["test"], "raeume.xlsx")] } });
  fireEvent.click(check);
  const choices = await screen.findByRole("group", { name: /Raumnummern/ });
  fireEvent.click(within(choices).getByText(/Vorschläge prüfen/));
  fireEvent.click(screen.getByRole("radio", { name: "Datei übernehmen" }));
  const choice = within(choices).getByRole<HTMLInputElement>("checkbox", {
    name: /2111 R10.*1-166/,
  });
  expect(choice.checked).toBe(false);
  expect(within(choices).getAllByRole("checkbox")).toHaveLength(1);
  expect(within(choices).getByText("2111 Z02")).toBeDefined();
  fireEvent.click(choice);
  expect(choice.checked).toBe(true);
  fireEvent.click(check);
  fireEvent.click(await screen.findByText(/Vorschläge prüfen/));
  expect(
    (await screen.findByRole<HTMLInputElement>("checkbox", { name: /2111 R10.*1-166/ })).checked,
  ).toBe(false);
});

function lastPage(name: string, pages: number) {
  const navigation = within(screen.getByRole("navigation", { name }));
  const next = navigation.getByRole<HTMLButtonElement>("button", { name: "Weiter" });
  for (let i = 1; i < pages; i++) {
    expect(next.disabled).toBe(false);
    fireEvent.click(next);
  }
  expect(next.disabled).toBe(true);
}

test("T-02 NFA-102 #245 · Alle Geräte und Befunde bis zum letzten Eintrag, Kopfhinweis am Anfang", async () => {
  const base = controllerPreview(1);
  const devices = Array.from({ length: 355 }, (_, i) => ({
    name: "Gerät " + (i + 1),
    gaDevice: "BAA",
    status: i === 0 ? "different" : "same",
    template: "AaaVtlNN",
    note: null,
    version: 1,
    lockedBy: null,
    differences:
      i === 0
        ? [
            {
              key: "269|2111|BAA|R03Vtl14|AO01|textFix",
              field: "textFix",
              selectable: true,
              file: "Zuluft",
              infralink: "Abluft",
            },
          ]
        : [],
  }));
  const issues = [
    ...Array.from({ length: 301 }, (_, i) => ({
      row: i + 20,
      sheet: "BAA",
      message: "Befund " + (i + 1),
      severity: "warning",
    })),
    { row: 7, sheet: "BBA", severity: "warning", message: "C7 am Bus prüfen" },
  ];
  vi.stubGlobal("fetch", async () => Response.json({ ...base, devices, issues }));
  const { input, check } = mountImport();
  fireEvent.change(input, { target: { files: [new File(["test"], "test.xlsx")] } });
  fireEvent.click(check);
  const header = await screen.findByText("C7 am Bus prüfen");
  expect(header.closest("details")?.open).toBe(true);
  const first = screen.getByText("Gerät 1");
  expect(header.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByText("1 Feld"));
  expect(screen.getByText("269|2111|BAA|R03Vtl14|AO01")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Datei «Zuluft»" }));
  lastPage("B5-Feldgeräte", 8);
  expect(screen.getByText("Gerät 355")).toBeTruthy();
  expect(screen.queryByText("Gerät 1")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^abweichend/ }));
  expect(screen.getByText("Gerät 1")).toBeTruthy();
  fireEvent.click(screen.getByText("1 Feld"));
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Datei «Zuluft»" }).checked).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Alle \(355\)/ }));
  expect(screen.getByText("1–50 von 355")).toBeTruthy();
  lastPage("B5-Befunde", 16);
  expect(screen.getByText("Befund 301")).toBeTruthy();
});

test("T-02 #245 · Sperrgründe seitenweise anzeigen und nur die Zusammenfassung ankündigen", async () => {
  const blockers = Array.from({ length: 303 }, (_, i) => "Sperrgrund " + (i + 1));
  vi.stubGlobal("fetch", async () => Response.json({ ...controllerPreview(1), blockers }));
  const { input, check } = mountImport();
  fireEvent.change(input, { target: { files: [new File(["test"], "test.xlsx")] } });
  fireEvent.click(check);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("303");
  expect(alert.textContent).not.toContain("Sperrgrund 1");
  expect(screen.getByText("Sperrgrund 1")).toBeTruthy();
  expect(screen.queryByText("Sperrgrund 303")).toBeNull();
  lastPage("B5-Sperrgründe", 31);
  expect(screen.getByText("Sperrgrund 303")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Übernehmen" })).toBeNull();
});
