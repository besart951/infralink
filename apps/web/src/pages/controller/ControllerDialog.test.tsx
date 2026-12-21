import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../../feedback/toaster.tsx";
import { expectAccessible } from "../../test/accessibility.ts";
import { ControllerDialog } from "./ControllerDialog.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
});
const header = {
  id: "aaa",
  controlCabinetId: "cab",
  letter: "A",
  version: 3,
  deviceInstance: 1_500_228,
  description: "Lüftung",
  location: "1-125",
  ipAddress: "",
  subnetMask: "",
  gateway: "",
  vlan: null,
  deviceName: "B015_228_1111_AAA",
  canEditHeader: true,
};
function view(client: QueryClient, controller = header, onClose = () => {}) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <ControllerDialog
          tenantId="tenant"
          target={{ kind: "edit", controller }}
          onClose={onClose}
        />
      </Toaster>
    </QueryClientProvider>
  );
}
function field(name: string, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
}
test("PR-10: ungültige Subnetzmaske ohne Gateway am Eingabefeld korrigieren", () => {
  const send = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", send);
  render(view(new QueryClient()));
  field("Subnetzmaske", "255.0.255.0");
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  const mask = screen.getByRole("textbox", { name: "Subnetzmaske" });
  expect(mask.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(mask);
  expect(send).not.toHaveBeenCalled();
  field("Subnetzmaske", "255.255.255.0");
  expect(mask.getAttribute("aria-invalid")).toBe("false");
});

test("FA-207: Kopfdaten gemeinsam mit ursprünglicher Version speichern", async () => {
  const send = vi.fn<typeof fetch>(async () =>
    Response.json({ controller: header, gatewayOutsideSubnet: false }),
  );
  vi.stubGlobal("fetch", send);
  const closed = vi.fn();
  const { container } = render(view(new QueryClient(), header, closed));
  field("IP-Adresse", "192.0.2.21");
  field("Gateway", "192.0.2.1");
  field("Subnetzmaske", "255.255.255.0");
  expect(send).not.toHaveBeenCalled();
  await expectAccessible(container);
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(send).toHaveBeenCalledOnce();
  const args = send.mock.calls[0];
  if (!args) {
    throw new Error("PATCH fehlt");
  }
  const request = new Request(...args);
  expect(request.method).toBe("PATCH");
  expect(new URL(request.url).pathname).toBe("/controllers/aaa");
  expect(await request.json()).toEqual({
    version: 3,
    description: "Lüftung",
    location: "1-125",
    deviceInstance: 1_500_228,
    ipAddress: "192.0.2.21",
    subnetMask: "255.255.255.0",
    gateway: "192.0.2.1",
    vlan: null,
  });
});
test("FA-207, FA-708: Live-Änderung erhält die eigene Eingabe und verhindert Überschreiben", () => {
  const client = new QueryClient();
  const { rerender } = render(view(client));
  field("Standort", "1-126");
  rerender(view(client, { ...header, version: 4, location: "1-127" }));
  expect(screen.getByDisplayValue("1-126")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("geändert");
  expect(screen.getByRole("button", { name: "Speichern" }).hasAttribute("disabled")).toBe(true);
});
test("FA-104: Kopfdaten ohne Schreibrecht nur lesen", () => {
  render(view(new QueryClient(), { ...header, canEditHeader: false }));
  expect(screen.getByText("1-125")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Speichern" })).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});
