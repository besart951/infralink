import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../../feedback/toaster.tsx";
import { expectAccessible } from "../../test/accessibility.ts";
import { MstpDialog } from "./MstpDialog.tsx";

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
const device = { id: "bus", gaDevice: "ABA", name: "Nord", version: 2 };
function view(
  client: QueryClient,
  close: () => void,
  edit?: typeof device,
  usedLetters: ReadonlyArray<string> = [],
) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <MstpDialog
          tenantId="t"
          controllerId="c"
          letter="A"
          usedLetters={usedLetters}
          device={edit}
          onClose={close}
        />
      </Toaster>
    </QueryClientProvider>
  );
}
test.each([true, false])(
  "FA-209: MS/TP-Bezeichnung ändern oder anlegen (Änderung %s)",
  async (edit) => {
    const close = vi.fn();
    const send = vi.fn<typeof fetch>(async () => Response.json(device));
    vi.stubGlobal("fetch", send);
    const { container } = render(view(new QueryClient(), close, edit ? device : undefined));
    const field = screen.getByRole("textbox", { name: /Bezeichnung/ });
    const save = screen.getByRole("button", { name: edit ? "Speichern" : "Anlegen" });
    fireEvent.change(field, { target: { value: "   " } });
    expect(save.hasAttribute("disabled")).toBe(true);
    fireEvent.change(field, { target: { value: " West " } });
    await expectAccessible(container);
    fireEvent.click(save);
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    const args = send.mock.calls[0];
    if (!args) {
      throw new Error("Keine Anfrage");
    }
    const request = new Request(...args);
    expect(request.method).toBe(edit ? "PATCH" : "POST");
    expect(new URL(request.url).pathname).toBe(
      edit ? "/mstp-devices/bus" : "/controllers/c/mstp-devices",
    );
    expect(await request.json()).toEqual(
      edit ? { version: 2, name: "West" } : { name: "West", expectedGaDevice: "ABA" },
    );
  },
);
test("FA-209, FA-708: Live-Umbenennung sperrt den veralteten Entwurf", () => {
  const client = new QueryClient();
  const close = vi.fn();
  const { rerender } = render(view(client, close, device));
  rerender(view(client, close, { ...device, version: 3, name: "Ost" }));
  expect(screen.getByDisplayValue("Nord")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("geändert");
  expect(screen.getByRole("button", { name: "Speichern" }).hasAttribute("disabled")).toBe(true);
});

test("FA-209, FA-708: neue Bezeichnung vergleichen und mit neuer Version fortsetzen", async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json(device));
  vi.stubGlobal("fetch", send);
  const client = new QueryClient();
  const close = vi.fn();
  const { rerender } = render(view(client, close, device));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "West" } });
  rerender(view(client, close, { ...device, version: 3, name: "Süd" }));
  fireEvent.click(screen.getByRole("button", { name: "Meins behalten" }));
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const args = send.mock.calls[0];
  if (!args) {
    throw new Error("PATCH fehlt");
  }
  expect(await new Request(...args).json()).toEqual({ version: 3, name: "West" });
});

test("FA-209, FA-708 #235: Vorschau bleibt nachvollziehbar, geänderte Kennung wird neu bestätigt", async () => {
  const send = vi.fn<typeof fetch>(async () => Response.json({ ...device, gaDevice: "ACA" }));
  vi.stubGlobal("fetch", send);
  const client = new QueryClient();
  const close = vi.fn();
  const { rerender } = render(view(client, close));
  expect(screen.getByText("ABA")).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Nord" } });
  rerender(view(client, close, undefined, ["B"]));
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Anlegen" });
  expect(save.disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("ABA");
  fireEvent.click(screen.getByRole("button", { name: "ACA übernehmen" }));
  expect(screen.getByDisplayValue("Nord")).toBeTruthy();
  fireEvent.click(save);
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const args = send.mock.calls[0];
  if (!args) {
    throw Error("Keine Anfrage");
  }
  expect(await new Request(...args).json()).toEqual({ name: "Nord", expectedGaDevice: "ACA" });
});

test("FA-209 #235: Keine freien Busbuchstaben, importierte Arten behalten ihre Kennung", () => {
  const client = new QueryClient();
  const close = vi.fn();
  const usedLetters = "BCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  render(view(client, close, undefined, usedLetters));
  expect(screen.getByRole("alert").textContent).toContain("belegt");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Anlegen" }).disabled).toBe(true);
  cleanup();
  render(view(client, close, { ...device, gaDevice: "ABB" }, usedLetters));
  expect(screen.getByRole("dialog", { name: /ABB umbenennen/ })).toBeTruthy();
});

test("FA-209, FA-554 #235: Escape erhält die Eingabe bis zum ausdrücklichen Verwerfen", () => {
  const close = vi.fn();
  render(view(new QueryClient(), close));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Regler" } });
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  fireEvent.click(screen.getByRole("button", { name: "Weiter bearbeiten" }));
  expect(screen.getByDisplayValue("Regler")).toBeTruthy();
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
  fireEvent.click(screen.getByRole("button", { name: "Eingaben verwerfen" }));
  expect(close).toHaveBeenCalledOnce();
});
