import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import { test, expect, afterEach, vi } from "vite-plus/test";
import { GmsComparison } from "./GmsComparison.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const checksum = "e".repeat(64),
  extractChecksum = "f".repeat(64),
  fingerprint = "a".repeat(64);
const summary = {
  expected: 663,
  actual: 663,
  missing: 0,
  extra: 0,
  names: 0,
  stateTexts: 1,
  units: 0,
  ok: false,
};
const diff = {
  objectName: "B015_228_1111_AAA_AblTem01_MV01",
  type: "MV",
  instanceNumber: 8,
  expectedPosition: 19,
  actualPosition: 60,
  changes: [
    { field: "states", expected: ["Aus", "Kühlen", "Heizen"], actual: ["Aus", "Heizen", "Kühlen"] },
  ],
};
const file = new File(["{}"], "gms-ruecklauf.json", { type: "application/json" });
const confirm = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Vergleich protokollieren" });
const open = () => fireEvent.click(screen.getByRole("button", { name: "GMS vergleichen" }));
const choose = () =>
  fireEvent.change(screen.getByLabelText(/GMS-Auszug/), { target: { files: [file] } });
const reference = (value: string) =>
  fireEvent.change(screen.getByLabelText(/Nachweisverweis/), { target: { value } });
function setup({
  failures = [],
  rows = [diff],
}: { failures?: Array<number>; rows?: Array<typeof diff> } = {}) {
  const requests: Array<string> = [];
  const receipts: Array<unknown> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      requests.push(request.method + " " + path);
      if (request.method === "GET") {
        return Response.json(receipts);
      }
      if (path.endsWith("/preview")) {
        return Response.json({
          checksum,
          extractChecksum,
          summary,
          fingerprint,
          total: rows.length,
          offset: 0,
          differences: rows,
        });
      }
      const status = failures.shift();
      if (status) {
        return Response.json(
          {
            code: status === 409 ? "VERSION_CONFLICT" : "UNKNOWN",
            message: "Testfehler " + status,
          },
          { status },
        );
      }
      receipts.push({
        checksum,
        extractChecksum,
        summary,
        mode: "local",
        reference: "Ablage/Test-17",
        version: 1,
        author: "Test MTE",
        createdAt: "2026-12-27T10:11:00Z",
      });
      return Response.json(receipts[0], { status: 201 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <GmsComparison scope={{ tenantId: "t", controllerId: "c" }} version={2} />
    </QueryClientProvider>,
  );
  return { client, requests };
}
async function preview() {
  open();
  choose();
  fireEvent.click(screen.getByRole("button", { name: "Auszug prüfen" }));
  await screen.findByText("Zustandsreihenfolge");
}
test("FA-825 · T-34 · Auch bei 663 von 663 eine geänderte Zustandsreihenfolge mit Soll- und Ist-Position zeigen", async () => {
  const { client, requests } = setup();
  expect(requests).toEqual([]);
  await preview();
  expect(screen.getByText(diff.objectName).textContent).toBe(diff.objectName);
  expect(screen.getByText(/Soll 19 · Ist 60/)).toBeDefined();
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "Aus",
    "Kühlen",
    "Heizen",
    "Aus",
    "Heizen",
    "Kühlen",
  ]);
  expect(screen.getByText(/1 Abweichung/)).toBeDefined();
  expect(screen.getByText(/1 Zustandsliste$/)).toBeDefined();
  expect(confirm().disabled).toBe(true);
  reference("https://ablage.test/?schluessel=privat");
  fireEvent.click(screen.getByLabelText(/Ergebnis geprüft/));
  expect(confirm().disabled).toBe(true);
  reference("ablage.example/s/abc123");
  fireEvent.click(screen.getByLabelText(/Ergebnis geprüft/));
  expect(confirm().disabled).toBe(true);
  reference("Ablage/Test-17");
  expect(confirm().disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/Ergebnis geprüft/));
  expect(confirm().disabled).toBe(false);
  fireEvent.click(confirm());
  await screen.findByText(/Ablage\/Test-17/);
  expect(screen.queryByText("Zustandsreihenfolge")).toBeNull();
  expect(screen.getByLabelText<HTMLInputElement>(/GMS-Auszug/).value).toBe("");
  expect(requests.filter((s) => s.startsWith("POST"))).toEqual([
    "POST /controllers/c/ede/2/gms/preview",
    "POST /controllers/c/ede/2/gms",
  ]);
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    ),
  ).not.toContain("Kühlen");
  expect(client.getMutationCache().getAll()).toHaveLength(0);
});
test("FA-825 · T-34 · Ein Netzfehler behält den Entwurf, veraltete Vorschau verlangt erneute Prüfung", async () => {
  setup({ failures: [503, 409] });
  await preview();
  reference("Archiv/LOKAL-18");
  fireEvent.click(screen.getByLabelText(/Ergebnis geprüft/));
  for (const status of [503, 409]) {
    fireEvent.click(confirm());
    await screen.findByText(status === 409 ? /Die Vorschau ist veraltet/ : /Testfehler 503/);
    expect(screen.getByText("Zustandsreihenfolge")).toBeDefined();
    expect(screen.getByDisplayValue("Archiv/LOKAL-18")).toBeDefined();
    expect(confirm().disabled).toBe(status === 409);
  }
  fireEvent.click(screen.getByRole("button", { name: "Auszug prüfen" }));
  await waitFor(() =>
    expect(screen.queryByText(/Testfehler|Die Vorschau ist veraltet/)).toBeNull(),
  );
  expect(await screen.findByDisplayValue("Archiv/LOKAL-18")).toBeDefined();
  expect(confirm().disabled).toBe(true);
});

test("NFA-102 · T-34 · Zustände längerer Listen seitenweise und positionsgenau zeigen", async () => {
  const states = Array.from({ length: 75 }, (_, i) => "Wert " + (i + 1));
  setup({
    rows: [
      {
        ...diff,
        changes: [
          { field: "states", expected: states, actual: [...states.slice(0, -1), "Anderer Wert"] },
        ],
      },
    ],
  });
  await preview();
  expect(screen.queryByText("Anderer Wert")).toBeNull();
  expect(screen.getAllByRole("listitem").length).toBeLessThan(150);
  fireEvent.click(screen.getByRole("button", { name: "Weitere Zustände im Ist" }));
  expect(screen.getByText("Anderer Wert")).toBeDefined();
  expect(screen.getByText("Anderer Wert").closest("ol")?.start).toBe(51);
  expect(screen.getAllByText("Wert 1")).toHaveLength(1);
});

test("T-12 · Nachweis des Integrators braucht ein geprüftes externes Protokoll. Eine neue Datei setzt die Vorschau zurück.", async () => {
  setup();
  await preview();
  reference("Ablage/Test-17");
  fireEvent.change(screen.getByLabelText("Art des Vergleichs"), {
    target: { value: "integrator" },
  });
  fireEvent.click(screen.getByLabelText(/Ergebnis geprüft/));
  expect(confirm().disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/Importprotokoll des Integrators/));
  expect(confirm().disabled).toBe(false);
  choose();
  await waitFor(() => expect(screen.queryByText("Zustandsreihenfolge")).toBeNull());
  expect(screen.queryByRole("button", { name: "Vergleich protokollieren" })).toBeNull();
});
