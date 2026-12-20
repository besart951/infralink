import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { DeviceFormDialog } from "./DeviceFormDialog.tsx";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
});
afterEach(cleanup);

function setup() {
  const close = vi.fn();
  const report = vi.fn();
  const form = (dirty: boolean, saving = false) => (
    <DeviceFormDialog
      title="Feldgerät anlegen"
      onStateChange={report}
      onClose={close}
      dirty={dirty}
      saving={saving}
      submit={<button type="submit">Anlegen</button>}
    >
      <input aria-label="Text individuell" defaultValue="Test" />
    </DeviceFormDialog>
  );
  const view = render(form(false));
  return { close, report, view, form, user: userEvent.setup() };
}

test("FA-501, FA-554: Unverändertes Formular schliesst sofort, Bearbeiten bleibt bei Escape erhalten", async () => {
  const { close, report, view, form, user } = setup();
  expect(report).toHaveBeenLastCalledWith({ dirty: false, saving: false });
  await user.click(screen.getByText("Abbrechen"));
  expect(close).toHaveBeenCalledOnce();
  close.mockClear();
  const input = screen.getByRole("textbox");
  await user.type(input, " A");
  view.rerender(form(true));
  expect(report).toHaveBeenLastCalledWith({ dirty: true, saving: false });
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByRole("status").textContent).toContain("Ungespeichert");
  expect(dialog.textContent).toContain("nur in diesem Tab");
  expect(fireEvent(dialog, new Event("cancel", { cancelable: true }))).toBe(false);
  const safe = screen.getByRole("button", { name: "Weiter bearbeiten" });
  expect(document.activeElement).toBe(safe);
  await user.click(safe);
  expect(screen.getByDisplayValue("Test A")).toBe(input);
  expect(close).not.toHaveBeenCalled();
  // Nicht abbrechbare native Schliessanforderung (wiederholtes Escape).
  dialog.removeAttribute("open");
  fireEvent(dialog, new Event("close"));
  expect(dialog.hasAttribute("open")).toBe(true);
  await user.click(screen.getByRole("button", { name: "Weiter bearbeiten" }));
  expect(screen.getByDisplayValue("Test A")).toBe(input);
  await user.click(within(dialog).getByRole("button", { name: "Schliessen" }));
  await user.click(screen.getByRole("button", { name: "Eingaben verwerfen" }));
  expect(close).toHaveBeenCalledOnce();
  view.unmount();
  expect(report).toHaveBeenLastCalledWith(undefined);
});

test("FA-554: Beim Speichern nicht schliessen, nach Fehler erneut entscheiden", async () => {
  const { close, report, view, form, user } = setup();
  view.rerender(form(true, true));
  expect(report).toHaveBeenLastCalledWith({ dirty: true, saving: true });
  await user.click(screen.getByText("Abbrechen"));
  await user.click(screen.getByRole("button", { name: "Schliessen" }));
  expect(fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }))).toBe(
    false,
  );
  expect(close).not.toHaveBeenCalled();
  view.rerender(form(true));
  await user.click(screen.getByText("Abbrechen"));
  expect(screen.getByRole("button", { name: "Eingaben verwerfen" })).toBeTruthy();
  expect(close).not.toHaveBeenCalled();
});
