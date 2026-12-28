import { afterEach, test, expect, vi } from "vite-plus/test";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { CHECKS } from "@infralink/domain";
import {
  authorizedPilot as start,
  load,
  comparison,
  context,
  proof,
  decision,
  log,
} from "@infralink/domain/testing/pilot";
import { PilotEditor } from "./PilotEditor.tsx";
import { Readiness } from "./Readiness.tsx";
import { EvidenceFields } from "./EvidenceFields.tsx";
afterEach(cleanup);
const show = (failed = false) => (
  <Readiness
    entries={log(start, ...CHECKS.map((key) => proof(key)), decision)}
    context={
      failed
        ? {
            ...context,
            comparisons: [comparison, { ...comparison, id: "anderer", version: 2, ok: false }],
          }
        : context
    }
    editable
    onEdit={vi.fn()}
  />
);

test("FA-827 · Die drei Bereiche und ein fehlgeschlagener Nachtest sind auch nach einer positiven Bewertung sichtbar", () => {
  const ui = render(show());
  expect(screen.getByText("Positiv bewertet")).toBeDefined();
  expect(screen.getByText("B5-Objektliste")).toBeDefined();
  expect(screen.getByText("Stammdaten")).toBeDefined();
  expect(screen.getByText("Makros und XLSM")).toBeDefined();
  ui.rerender(show(true));
  expect(screen.queryByText("Positiv bewertet")).toBeNull();
  expect(screen.getByText(/Vergleich nicht mehr aktuell/)).toBeDefined();
  expect(screen.getByText(/Positive Bewertung gesperrt/)).toBeDefined();
});
test("T-36 · Fehlschlag bleibt nach erfolgreichem Nachtest im Verlauf. Lokale Probe darf keine externe Bestätigung erfassen.", () => {
  const slow = {
    ...proof("load"),
    measurements: { ...load, importMs: 70_100 },
    state: "failed",
    next: "Wiederholen",
  } as const;
  const onEdit = vi.fn();
  const ui = render(
    <Readiness
      entries={log({ ...start, mode: "local", authorized: false }, slow, {
        ...proof("load"),
        follows: 2,
      })}
      context={context}
      editable
      onEdit={onEdit}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Nachtest · T-11 · Leistung" }));
  expect(onEdit).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "evidence",
      check: "load",
      previous: expect.objectContaining({ version: 3 }),
    }),
  );
  ui.unmount();
  render(
    <EvidenceFields
      edit={{ kind: "evidence", check: "load", previous: { action: slow, version: 2 } }}
      start={{ ...start, mode: "local", authorized: false }}
      comparisons={[]}
    />,
  );
  expect(screen.queryByRole("option", { name: "Extern bestätigt" })).toBeNull();
  expect(screen.getByText(/Nachtest zu Eintrag 2/)).toBeDefined();
  fireEvent.change(screen.getByLabelText(/Prüfstatus/), { target: { value: "local" } });
  expect(screen.getByLabelText<HTMLInputElement>(/B5-Import in ms/).required).toBe(true);
});

test("T-36 · Wechsel auf «Nicht bestanden» erhält die für den Nachtest eingegebenen Messungen", () => {
  render(
    <EvidenceFields
      edit={{ kind: "evidence", check: "load", previous: undefined }}
      start={start}
      comparisons={[]}
    />,
  );
  const status = screen.getByLabelText(/Prüfstatus/);
  fireEvent.change(status, { target: { value: "local" } });
  fireEvent.change(screen.getByLabelText(/B5-Import in ms/), { target: { value: "70’100" } });
  fireEvent.change(status, { target: { value: "failed" } });
  expect(screen.getByLabelText<HTMLInputElement>(/Messwerte vollständig vorhanden/).checked).toBe(
    true,
  );
  expect(screen.getByLabelText<HTMLInputElement>(/B5-Import in ms/).value).toBe("70’100");
  fireEvent.change(status, { target: { value: "open" } });
  fireEvent.change(status, { target: { value: "local" } });
  expect(screen.getByLabelText<HTMLInputElement>(/B5-Import in ms/).value).toBe("70’100");
});

test("FA-827 · T-36 · Ein Fehlversuch ist in der Übersicht am Nachtest erkennbar, die Zahlen sind schweizerisch formatiert", () => {
  const failed = {
    ...proof("load"),
    state: "failed",
    measurements: { ...load, importMs: 70_100 },
    next: "Wiederholen",
  } as const;
  render(
    <Readiness
      entries={log(start, failed, { ...proof("load"), follows: 2 })}
      context={context}
      editable
      onEdit={vi.fn()}
    />,
  );
  expect(screen.getByText(/1 Fehlversuch/)).toBeDefined();
  expect(screen.getByRole("button", { name: /Nachtest.*T-11 · Leistung/ })).toBeDefined();
  fireEvent.click(screen.getByText(/Mit Nachtest vergleichen/));
  expect(screen.getByText(/70['’]100 ms/)).toBeDefined();
  expect(screen.getByText(/59['’]999 ms/)).toBeDefined();
});

test("FA-827 · Das erste falsche Messfeld erhält einen verständlichen Hinweis und den Fokus", () => {
  const save = vi.fn();
  const { container } = render(
    <PilotEditor
      context={context}
      entries={log(start)}
      edit={{ kind: "evidence", check: "load", previous: undefined }}
      saving={false}
      disabled={false}
      serverError=""
      save={save}
      cancel={vi.fn()}
      change={vi.fn()}
    />,
  );
  const form = container.querySelector("form");
  if (!form) {
    throw Error("Formular fehlt");
  }
  const field = (name: string) => {
    const item = form.querySelector<HTMLInputElement>('[name="' + name + '"]');
    if (!item) {
      throw Error("Eingabe fehlt " + name);
    }
    return item;
  };
  for (const [key, value] of Object.entries({
    state: "local",
    basis: "Test",
    reference: "Test/T11",
    result: "Nachtest",
    objects: "100’461",
    controllers: "150",
    listMs: "12,4",
    createMs: "40",
    exportMs: "2300",
    importMs: "5'5",
    liveMs: "125",
  })) {
    fireEvent.change(field(key), { target: { value } });
  }
  fireEvent.submit(form);
  expect(document.activeElement).toBe(field("importMs"));
  expect(field("importMs").getAttribute("aria-invalid")).toBe("true");
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(field("importMs"), { target: { value: "60’000" } });
  fireEvent.submit(form);
  expect(screen.getByText(/unter 60’000 ms/)).toBeDefined();
  expect(save).not.toHaveBeenCalled();
  fireEvent.change(field("importMs"), { target: { value: "59’999,9" } });
  fireEvent.submit(form);
  expect(save).toHaveBeenCalledWith(
    "",
    expect.objectContaining({
      measurements: expect.objectContaining({ objects: 100_461, importMs: 59_999.9 }),
    }),
  );
});
