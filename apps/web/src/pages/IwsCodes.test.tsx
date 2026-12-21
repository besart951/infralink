import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../feedback/toaster.tsx";
import { expectAccessible } from "../test/accessibility.ts";
import { IwsSelection, IwsDialog, chosenIws } from "./IwsCodes.tsx";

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
const a = { id: "a", letter: "A", number: 20, version: 2 };
const b = { id: "b", letter: "B", number: 15, version: 3 };
const codes = [a, b];
function Picker() {
  const [selected, change] = useState<ReadonlySet<string>>(new Set(["b"]));
  return <IwsSelection codes={codes} selected={selected} onChange={change} />;
}
test("FA-201: Suche nach A020 lässt auch ausgeblendete B15-Zuordnung bestehen", async () => {
  const { container } = render(<Picker />);
  const input = screen.getByRole("searchbox");
  fireEvent.change(input, { target: { value: "a020" } });
  expect(screen.queryByRole("switch", { name: "IWS B15" })).toBeNull();
  fireEvent.click(screen.getByRole("switch", { name: "IWS A20" }));
  expect(screen.getByText(/2 ausgewählt/)).toBeTruthy();
  fireEvent.change(input, { target: { value: "" } });
  expect(screen.getAllByRole("switch", { checked: true })).toHaveLength(2);
  await expectAccessible(container);
});
test("FA-201: mehrere Codes verlangen eine bewusste Wahl, einschliesslich ohne IWS", () => {
  expect(chosenIws(codes, undefined)).toBeUndefined();
  expect(chosenIws(codes, null)).toBeNull();
  expect(chosenIws(codes, "b")).toBe("b");
  expect(chosenIws([a], "b")).toBeUndefined();
  expect(chosenIws([a], undefined)).toBe("a");
  expect(chosenIws([], undefined)).toBeNull();
});
function correction(locked = 0, version = 3) {
  const send = vi.fn(async (request: Request) =>
    Response.json(
      request.method === "GET"
        ? { version, cabinets: 2, controllers: 3, objects: 7, locked }
        : { iwsCode: { ...b, number: 16, version: 4 }, renamed: 6, skipped: ["Altname"] },
    ),
  );
  vi.stubGlobal("fetch", send);
  const close = vi.fn();
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <Toaster>
        <IwsDialog tenantId="t" current={b} onClose={close} />
      </Toaster>
    </QueryClientProvider>,
  );
  return { ...view, send, close };
}
test("FA-201, FA-204: Wirkung vor der Korrektur zeigen und unveränderte Quellnamen ausweisen", async () => {
  const { send, close, container } = correction();
  await screen.findByText(/7 Objekte/);
  const input = screen.getByRole("textbox", { name: /IWS-Code/ });
  const save = screen.getByRole("button", { name: "Korrigieren" });
  for (const code of ["A000", "B015", "3"]) {
    fireEvent.change(input, { target: { value: code } });
    expect(save.hasAttribute("disabled")).toBe(true);
  }
  fireEvent.change(input, { target: { value: "b016" } });
  expect(screen.getByText(/B015 → B016/)).toBeTruthy();
  await expectAccessible(container);
  fireEvent.click(save);
  await screen.findByText("Altname");
  expect(close).not.toHaveBeenCalled();
  const request = send.mock.calls.find(([r]) => r.method === "PATCH")?.[0];
  expect(await request?.json()).toEqual({ letter: "B", number: 16, version: 3 });
  expect(screen.getByText(/6 Objektnamen/)).toBeTruthy();
});
test.each([
  [1, 3],
  [0, 4],
])(
  "FA-204, FA-708: gesperrte SPS oder veralteter Dialog verhindert Korrektur (%s, %s)",
  async (locked, version) => {
    const { send } = correction(locked, version);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/gesperrt|geändert/));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "B16" } });
    expect(screen.getByRole("button", { name: "Korrigieren" }).hasAttribute("disabled")).toBe(true);
    expect(send.mock.calls.every(([r]) => r.method === "GET")).toBe(true);
  },
);
