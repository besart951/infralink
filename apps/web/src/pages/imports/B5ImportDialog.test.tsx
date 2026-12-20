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
  HTMLDialogElement.prototype.showModal ??= showModal;
  HTMLDialogElement.prototype.close ??= close;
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
  fireEvent.click(within(group).getByRole("checkbox"));
  expect(apply.disabled).toBe(false);
  fireEvent.change(input, { target: { files: [new File(["test2"], "b.xlsx")] } });
  expect(screen.queryByRole("button", { name: "Übernehmen" })).toBeNull();
  fireEvent.click(check);
  expect(
    (await screen.findByRole<HTMLButtonElement>("button", { name: "Übernehmen" })).disabled,
  ).toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
});
