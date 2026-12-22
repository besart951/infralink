import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
test("FA-206, PR-09: belegte Instanz erklären und nur eine freie Dezimalzahl senden", async () => {
  const proposal = {
    letter: "A",
    deviceName: "B015_228_3611_AAA",
    deviceInstance: 1_500_228,
    instanceTaken: true,
  };
  const send = vi.fn<typeof fetch>(async () =>
    Response.json({ controller: header, gatewayOutsideSubnet: false }),
  );
  vi.stubGlobal("fetch", send);
  const close = vi.fn();
  const client = new QueryClient();
  const cabinet = { id: "cab", canEdit: true, plants: [], controllerSuggestion: proposal };
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <ControllerDialog tenantId="tenant" target={{ kind: "new", cabinet }} onClose={close} />
      </Toaster>
    </QueryClientProvider>,
  );
  expect(screen.getByText("B015_228_3611_AAA")).toBeTruthy();
  expect(screen.getByText(/1500228.*vergeben/)).toBeTruthy();
  const input = screen.getByRole("textbox", { name: /Device Instance/ });
  const submit = screen.getByRole("button", { name: "Anlegen" });
  for (const value of ["1500228", "1e6", "0xB", "1.5", "4194303"]) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(submit);
    expect(input.getAttribute("aria-invalid")).toBe("true");
  }
  expect(send).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "1510228" } });
  fireEvent.click(submit);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const args = send.mock.calls[0];
  if (!args) {
    throw new Error("Anlage fehlt");
  }
  expect(await new Request(...args).json()).toMatchObject({
    deviceInstance: 1_510_228,
    expected: { letter: "A", deviceName: "B015_228_3611_AAA" },
  });
});

test("FA-207: VLAN-Fehler am Feld korrigieren, gültige Grenze speichern", async () => {
  const send = vi.fn<typeof fetch>(async () =>
    Response.json({ controller: header, gatewayOutsideSubnet: false }),
  );
  vi.stubGlobal("fetch", send);
  render(view(new QueryClient()));
  const input = screen.getByRole("textbox", { name: "VLAN" });
  const submit = screen.getByRole("button", { name: "Speichern" });
  for (const value of ["0", "4095", "2e3", "GA"]) {
    field("VLAN", value);
    fireEvent.click(submit);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(input);
    expect(screen.getByText(/1 bis 4094/)).toBeTruthy();
  }
  expect(send).not.toHaveBeenCalled();
  field("VLAN", "4094");
  fireEvent.click(submit);
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  const args = send.mock.calls[0];
  if (!args) {
    throw new Error("Kopfdaten fehlen");
  }
  expect(await new Request(...args).json()).toMatchObject({ vlan: "4094" });
});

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
  field("SPS-Einbauort", "1-126");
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

test("FA-207, FA-708: pro Feld entscheiden und zwischenzeitliche Zuordnungen beibehalten", async () => {
  const send = vi.fn<typeof fetch>(async () =>
    Response.json({ controller: header, gatewayOutsideSubnet: false }),
  );
  vi.stubGlobal("fetch", send);
  const client = new QueryClient();
  const { rerender, container } = render(view(client));
  field("SPS-Einbauort", "1-126");
  field("Beschreibung", "Zuluft West");
  field("Gateway", "192.0.2.254");
  const live = {
    ...header,
    version: 4,
    description: "Fortluft",
    location: "1-127",
    ipAddress: "192.0.2.2",
  };
  rerender(view(client, live));
  expect(screen.getByDisplayValue("192.0.2.2")).toBeTruthy();
  expect(screen.getAllByRole("group", { name: /Konflikt/ })).toHaveLength(2);
  const location = screen.getByRole("group", { name: "Konflikt SPS-Einbauort" });
  expect(location.textContent).toContain("1-127");
  await expectAccessible(container);
  fireEvent.click(within(location).getByRole("button", { name: "Meins behalten" }));
  expect(screen.getByRole("button", { name: "Speichern" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Neuen übernehmen" }));
  expect(screen.getByDisplayValue("Fortluft")).toBeTruthy();
  rerender(view(client, { ...live, version: 5 }));
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  const args = send.mock.calls[0];
  if (!args) {
    throw new Error("PATCH fehlt");
  }
  expect(await new Request(...args).json()).toMatchObject({
    version: 5,
    location: "1-126",
    description: "Fortluft",
    ipAddress: "192.0.2.2",
    gateway: "192.0.2.254",
  });
});
test("PR-09: der Server meldet eine eben vergebene Instanz am fokussierten Feld", async () => {
  const send = vi.fn<typeof fetch>(async () =>
    Response.json({ code: "PR-09", message: "Instanz belegt" }, { status: 409 }),
  );
  vi.stubGlobal("fetch", send);
  render(view(new QueryClient()));
  field("Device Instance *", "1501228");
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Instanz belegt"));
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /Device Instance/ }));
});

test("FA-207 #240 · Device Location in C7 bleibt eine frei gepflegte Einbauortangabe", () => {
  render(view(new QueryClient(), { ...header, location: "B15 01-125" }));
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "SPS-Einbauort" });
  expect(input.value).toBe("B15 01-125");
  expect(screen.getByText(/Device Location.*C7/)).toBeTruthy();
  field("SPS-Einbauort", "UG01");
  expect(input.value).toBe("UG01");
});

test("FA-207 PR-17 #243 · Vorlagenhinweise am Eingabefeld erklären", () => {
  render(view(new QueryClient(), header));
  field("Beschreibung", "(B-PAT) / Bez. Anlagendatenbank");
  field("SPS-Einbauort", "(B-PAT)");
  expect(screen.getAllByText(/Platzhalter.*Phase 5/)).toHaveLength(2);
  field("Beschreibung", "Busgate Süd");
  field("SPS-Einbauort", "UG01");
  expect(screen.queryByText(/Platzhalter.*Phase 5/)).toBeNull();
});
