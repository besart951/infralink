import type { LockHolder, ServerMessage } from "@infralink/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { CustomObjectDialog, SpecificationDialog } from "./DeviceDialogs.tsx";
import { detail, DEVICE, object } from "./device.fixture.ts";

const live = vi.hoisted(() => ({
  send: vi.fn(),
  cancelPendingLock: vi.fn(),
  onMessage: vi.fn<(listener: (message: ServerMessage) => void) => () => void>(() => () => {}),
}));
vi.mock("../../realtime/RealtimeProvider.tsx", () => ({ useLive: () => live }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
});

const other = { userId: "p", name: "Planung", expiresAt: "2026-12-20T22:28:00Z" };
const onSave = vi.fn(async () => {});
const props = { detail, onSave, onClose: vi.fn(), onStateChange: vi.fn() };
function setup(kind: "spec" | "custom", editable = true, lockedBy?: LockHolder) {
  const cache = new QueryClient();
  function view(holder?: LockHolder, blocked?: string) {
    const access = { holder, blocked };
    return (
      <QueryClientProvider client={cache}>
        {kind === "spec" ? (
          <SpecificationDialog {...props} editable={editable} access={access} />
        ) : (
          <CustomObjectDialog {...props} access={access} />
        )}
      </QueryClientProvider>
    );
  }
  const result = render(view(lockedBy));
  return {
    rerender: (holder?: LockHolder, blocked?: string) => result.rerender(view(holder, blocked)),
    unmount: result.unmount,
  };
}

test.each([
  ["spec", "Lieferant"],
  ["custom", "Adresse"],
] as const)(
  "FA-706 – %s sperrt beim Fokus und gibt den Entwurf erst beim Schliessen frei",
  (kind, label) => {
    const view = setup(kind);
    expect(live.send).not.toHaveBeenCalled();
    const field = screen.getByRole("textbox", { name: label });
    field.focus();
    expect(live.send).toHaveBeenCalledWith({ type: "lock", fieldDeviceId: DEVICE });
    act(() =>
      live.onMessage.mock.calls.at(-1)?.[0]({
        type: "lock-result",
        fieldDeviceId: DEVICE,
        ok: true,
        holder: null,
      }),
    );
    fireEvent.change(field, { target: { value: "42" } });
    field.blur();
    expect(live.send).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(live.send).toHaveBeenLastCalledWith({ type: "unlock", fieldDeviceId: DEVICE });
  },
);

test("FA-706 – bei Fremdsperre nur lesen, nach Freigabe ohne Neuladen weiterarbeiten", () => {
  const view = setup("spec", true, other);
  expect(screen.getByText(/wird bearbeitet von Planung/)).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Lieferant" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Speichern" })).toBeNull();
  expect(live.send).not.toHaveBeenCalled();
  view.rerender();
  const field = screen.getByRole("textbox", { name: "Lieferant" });
  field.focus();
  fireEvent.change(field, { target: { value: "Test" } });
  act(() =>
    live.onMessage.mock.calls.at(-1)?.[0]({
      type: "lock-result",
      fieldDeviceId: DEVICE,
      ok: false,
      holder: other,
    }),
  );
  expect(screen.getByText(/wird bearbeitet von Planung/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Speichern" })).toBeNull();
  const form = document.getElementById("spec-form");
  if (!form) {
    throw new Error("Spezifikationsformular fehlt");
  }
  fireEvent.submit(form);
  expect(onSave).not.toHaveBeenCalled();
  view.rerender(other);
  view.rerender();
  expect(screen.getByDisplayValue("Test")).toBeTruthy();
  view.rerender(undefined, "Zwischenzeitlich geändert");
  expect(screen.getByText("Zwischenzeitlich geändert")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Speichern" })).toBeNull();
});

test("FA-104, FA-706 – Lesende sperren keine Spezifikation", () => {
  setup("spec", false);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "Speichern" })).toBeNull();
  expect(live.send).not.toHaveBeenCalled();
});

test("PR-12, PR-14 – die Dublette einer NC-Adresse ist dreistellig erkennbar", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CustomObjectDialog
        {...props}
        access={{ holder: undefined, blocked: undefined }}
        detail={{
          ...detail,
          objects: [object({ type: "NC", address: 7, objectName: detail.device.name + "_NC007" })],
        }}
      />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Typ" }), { target: { value: "NC" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Adresse" }), { target: { value: "7" } });
  fireEvent.click(screen.getByRole("button", { name: "Hinzufügen" }));
  expect(screen.getByRole("alert").textContent).toContain("NC007");
  expect(onSave).not.toHaveBeenCalled();
});
