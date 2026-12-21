import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../../feedback/toaster.tsx";
import { expectAccessible } from "../../test/accessibility.ts";
import { ControllerPlants } from "./ControllerPlants.tsx";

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

const plants = [
  { id: "north", name: "Lüftung", number: "228 1111", code: 1111 },
  { id: "south", name: "Heizung", number: "228 2111", code: 2111 },
];
const current = {
  id: "baa",
  version: 3,
  letter: "B",
  canEditStructure: true,
  plantIds: ["south"],
  plantCounts: [{ plantId: "south", fieldDevices: 1 }],
};
function view(client: QueryClient, controller = current) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <ControllerPlants tenantId="tenant" plants={plants} controller={controller} />
      </Toaster>
    </QueryClientProvider>
  );
}
function open() {
  fireEvent.click(screen.getByRole("button", { name: /2111 · Anlagen BAA bearbeiten/ }));
}
test("FA-208: nur freie Anlagen lösen, belegte kennzeichnen und Zuordnungen gemeinsam speichern", async () => {
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  const { container } = render(view(new QueryClient()));
  open();
  expect(screen.getByRole("switch", { name: /2111 Heizung/ }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(/1 Feldgerät/)).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: /1111 Lüftung/ }));
  await expectAccessible(container);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const args = send.mock.calls[0];
  if (!args) {
    throw new Error("PUT fehlt");
  }
  const request = new Request(...args);
  expect(request.method).toBe("PUT");
  expect(new URL(request.url).pathname).toBe("/controllers/baa/plants");
  expect(await request.json()).toEqual({ version: 3, plantIds: ["south", "north"] });
});

test("FA-208, FA-708: keine Aktion ohne Recht, Entwurf bei Live-Konflikt gesperrt", () => {
  const client = new QueryClient();
  const { rerender } = render(view(client, { ...current, canEditStructure: false }));
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByText("2111")).toBeTruthy();
  rerender(view(client));
  open();
  fireEvent.click(screen.getByRole("switch", { name: /1111 Lüftung/ }));
  rerender(view(client, { ...current, version: 4 }));
  expect(screen.getByRole("alert").textContent).toContain("geändert");
  expect(screen.getByRole("button", { name: "Speichern" }).hasAttribute("disabled")).toBe(true);
});

test("FA-208, FA-708: parallele Änderungen vergleichen, fremde Freigabe nicht rückgängig machen", async () => {
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  const client = new QueryClient();
  const { rerender } = render(view(client, { ...current, plantCounts: [] }));
  open();
  fireEvent.click(screen.getByRole("switch", { name: /1111 Lüftung/ }));
  rerender(view(client, { ...current, version: 4, plantIds: [], plantCounts: [] }));
  expect(screen.getByRole("alert").textContent).toContain("2111");
  fireEvent.click(screen.getByRole("button", { name: "Auswahl abgleichen" }));
  fireEvent.click(screen.getByRole("button", { name: "Speichern" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const args = send.mock.calls[0];
  if (!args) {
    throw new Error("PUT fehlt");
  }
  expect(await new Request(...args).json()).toEqual({ version: 4, plantIds: ["north"] });
});
