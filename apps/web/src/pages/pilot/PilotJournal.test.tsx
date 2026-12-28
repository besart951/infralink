import { afterEach, expect, test, vi } from "vite-plus/test";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { target, start, conflict, clarify, resume } from "@infralink/domain/testing/pilot";
import type { PilotAction } from "@infralink/domain";
import { PilotEditor } from "./PilotEditor.tsx";
import { PilotOpening } from "./PilotOpening.tsx";
import { PilotJournal } from "./PilotJournal.tsx";

afterEach(cleanup);
const entries = (...actions: Array<PilotAction>) =>
  actions.map((action, i) => ({
    action,
    code: "PROBE",
    createdAt: "2026-12-21T15:03:00Z",
    author: "Test MTE",
    version: i + 1,
  }));
test("T-35 · Reale Zuständigkeiten sind Pflicht. Eine lokale Probe darf Testrollen verwenden.", () => {
  render(<PilotOpening targets={[target]} />);
  const mode = screen.getByLabelText(/Art des Laufs/);
  const responsibility = screen.getByLabelText<HTMLInputElement>(/IH-Koordination/);
  expect(responsibility.required).toBe(false);
  expect(screen.getByText(/AAA · 1500228/)).toBeDefined();
  fireEvent.change(mode, { target: { value: "pilot" } });
  expect(responsibility.required).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>(/Rückfallentscheid/).required).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>(/Echter Pilotauftrag liegt vor/).required).toBe(
    true,
  );
  fireEvent.change(mode, { target: { value: "local" } });
  expect(screen.queryByLabelText(/Echter Pilotauftrag liegt vor/)).toBeNull();
});
test("FA-826 · Konflikt zeigt beide Schränke und blockiert die Fortsetzung bis zur belegten Klärung", () => {
  const onEdit = vi.fn();
  const show = (actions: Array<PilotAction>, editable = true) => (
    <PilotJournal
      context={{ targets: [target], comparisons: [] }}
      entries={entries(...actions)}
      editable={editable}
      onEdit={onEdit}
    />
  );
  const view = render(show([start, conflict]));
  expect(screen.getAllByText(/228 4611 00/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/228 1111 00/).length).toBeGreaterThan(0);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Wiederaufnehmen" }).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "Konflikt 2 klären" }));
  expect(onEdit).toHaveBeenCalledWith({ kind: "clarify", conflict: 2 });
  view.rerender(show([start, conflict, clarify]));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Wiederaufnehmen" }).disabled).toBe(
    false,
  );
  view.rerender(
    <PilotJournal
      context={{ targets: [], comparisons: [] }}
      entries={entries(start, conflict, clarify)}
      editable={true}
      onEdit={onEdit}
    />,
  );
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Wiederaufnehmen" }).disabled).toBe(
    true,
  );
  expect(screen.getByText(/Die Zuordnung von Schrank und SPS hat sich geändert/)).toBeDefined();
  view.rerender(show([start, conflict, clarify, resume], false));
  expect(screen.queryByRole("button", { name: "Konflikt melden" })).toBeNull();
  expect(screen.getAllByText(/Probe\/Nachtest/).length).toBeGreaterThan(0);
});

test("T-35 · Fehlerhafte Kennung und Prüfsumme am Feld korrigieren, übrige Eingaben behalten", () => {
  const save = vi.fn();
  const { container } = render(
    <PilotEditor
      context={{ targets: [target], comparisons: [] }}
      edit={{ kind: "start" }}
      entries={[]}
      disabled={false}
      saving={false}
      serverError=""
      save={save}
      cancel={vi.fn()}
      change={vi.fn()}
    />,
  );
  const form = container.querySelector("form");
  if (!form) {
    throw Error("Auftragsformular fehlt");
  }
  const change = (name: string, value: string) => {
    const input = form.querySelector<HTMLInputElement>('input[name="' + name + '"]');
    if (!input) {
      throw Error("Eingabefeld fehlt " + name);
    }
    fireEvent.change(input, { target: { value } });
    return input;
  };
  const code = change("code", "-?");
  fireEvent.submit(form);
  expect(document.activeElement).toBe(code);
  expect(code.getAttribute("aria-invalid")).toBe("true");
  const software = change("software", "TEST-T35");
  change("code", "PROBE-228");
  change("plants.checksum", "a".repeat(64));
  const hash = change("b5.checksum", "defekt");
  fireEvent.submit(form);
  expect(document.activeElement).toBe(hash);
  expect(hash.getAttribute("aria-invalid")).toBe("true");
  expect(software.value).toBe("TEST-T35");
  expect(save).not.toHaveBeenCalled();
});
