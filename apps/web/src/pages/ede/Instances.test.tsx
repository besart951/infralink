import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { Instances } from "./Instances.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const full = "B015_228_2111_AAA_R03Tem01_AI01";
const moved = "B015_228_2111_AAA_R04Tem01_AI01";
const other = "B015_228_2111_AAA_R02Tem03_AI01";
const summary = {
  controller: "AAA",
  deviceInstance: 76,
  canEdit: true,
  total: 2,
  confirmed: 0,
  history: [],
};
const preview = {
  fingerprint: "e".repeat(64),
  checksum: "d".repeat(64),
  controller: "AAA",
  deviceInstance: 76,
  rows: [
    {
      position: 1,
      sourceName: other,
      type: "AI",
      instanceNumber: 14,
      targetName: other,
      previous: null,
      state: "exact",
    },
    {
      position: 2,
      sourceName: full,
      type: "AI",
      instanceNumber: 27,
      targetName: null,
      previous: null,
      state: "unmatched",
    },
    {
      position: 3,
      sourceName: "Andere SPS",
      type: "AI",
      instanceNumber: 28,
      targetName: null,
      previous: null,
      state: "foreign",
    },
  ],
  missing: [{ objectName: moved, type: "AI", instanceNumber: 1 }],
};
function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
}
function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
}
async function mount(canEdit = true, conflict = false, canPreview = canEdit) {
  HTMLDialogElement.prototype.showModal ??= showModal;
  HTMLDialogElement.prototype.close ??= close;
  const requests: Array<string> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      requests.push(request.url);
      if (request.url.endsWith("/preview")) {
        return Response.json(preview);
      }
      if (request.url.endsWith("/apply")) {
        return conflict
          ? Response.json(
              { code: "VERSION_CONFLICT", message: "SPS-Stand geändert. Vorschau neu erstellen." },
              { status: 409 },
            )
          : Response.json({ version: 1, count: 1 }, { status: 201 });
      }
      return Response.json({ ...summary, canEdit, canPreview });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Instances tenantId="t" controllerId="c" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Instanzen abgleichen" }));
  await screen.findByText(/0 von 2 bestätigt/);
  return requests;
}
const action = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
function change(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
async function start() {
  fireEvent.change(screen.getByLabelText(/JSON-Auszug/), {
    target: { files: [new File(["{}"], "test.json", { type: "application/json" })] },
  });
  change(/Quellstand/, "Test 01");
  expect(action("Vorschau erstellen").disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/Programmierte Instanzen bestätigt/));
  fireEvent.click(action("Vorschau erstellen"));
  await screen.findByText(full);
}
test("FA-823 · vor der Vorschau Quelle bestätigen, bei neuem Stand Vorschau und Bestätigung verwerfen", async () => {
  const requests = await mount();
  await start();
  expect(screen.getByText(/Fremde SPS/)).toBeDefined();
  expect(screen.getAllByRole("button", { name: "Einzeln prüfen" })).toHaveLength(1);
  expect(action("1 eindeutigen Treffer übernehmen").disabled).toBe(false);
  change(/Quellstand/, "Test 02");
  expect(screen.queryByText(full)).toBeNull();
  expect(action("Vorschau erstellen").disabled).toBe(true);
  expect(requests.some((url) => url.endsWith("/apply"))).toBe(false);
});
test("T-32 · der alte und der neue Name erfordern eine ausdrückliche Wahl und Begründung", async () => {
  const requests = await mount();
  await start();
  fireEvent.click(action("Einzeln prüfen"));
  const confirm = action("Einzeln bestätigen");
  expect(confirm.disabled).toBe(true);
  change(/Vollständiger Zielname/, moved);
  expect(confirm.disabled).toBe(true);
  change(/Begründung/, "  ");
  expect(confirm.disabled).toBe(true);
  change(/Begründung/, "Raum nach Zeichnung korrigiert");
  fireEvent.click(confirm);
  await screen.findByText(/Übernahme 1 gespeichert/);
  expect(requests.filter((url) => url.endsWith("/apply"))).toHaveLength(1);
});
test("T-32 · Konflikt entzieht veralteter Vorschau die Schreibmöglichkeit", async () => {
  await mount(true, true);
  await start();
  fireEvent.click(action("1 eindeutigen Treffer übernehmen"));
  await screen.findByText(/SPS-Stand geändert/);
  expect(screen.queryByRole("button", { name: /Treffer übernehmen/ })).toBeNull();
  expect(action("Vorschau erstellen").disabled).toBe(false);
});
test("FA-823 · Lesemodus ohne Upload", async () => {
  await mount(false);
  expect(screen.queryByLabelText(/JSON-Auszug/)).toBeNull();
  expect(screen.getByText(/Nur Lesen/)).toBeDefined();
});

test("FA-104 · Planer sehen die Vorschau, die Instanznummer braucht Ausführungsrechte", async () => {
  const requests = await mount(false, false, true);
  await start();
  expect(screen.getByText(/Nur Vorschau/)).toBeDefined();
  expect(screen.queryByRole("button", { name: /Treffer übernehmen|Einzeln prüfen/ })).toBeNull();
  expect(requests.some((url) => url.endsWith("/apply"))).toBe(false);
});
