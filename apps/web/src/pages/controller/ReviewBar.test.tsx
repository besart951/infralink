import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { acceptanceQuery } from "../../api/acceptance-queries.ts";
import { cleanup, fireEvent, render, screen, within, act, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vite-plus/test";
import {
  comparisonQuery,
  deviationPageQuery,
  reviewStateQuery,
  REVIEW_PAGE_SIZE,
} from "../../api/review-queries.ts";
import type { ReviewStateDto } from "../../api/review-queries.ts";
import { Toaster } from "../../feedback/toaster.tsx";
import { expectAccessible } from "../../test/accessibility.ts";
import { ReviewBar } from "./ReviewBar.tsx";
import { ReviewPanel } from "./ReviewPanel.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
}

function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
  this.dispatchEvent(new Event("close"));
}

beforeAll(() => {
  // jsdom kennt showModal() nicht vollständig; das Verhalten des Browsers prüft der Test im Browser.
  HTMLDialogElement.prototype.showModal ??= showModal;
  HTMLDialogElement.prototype.close ??= close;
});

/** Referenzprojekt 228 1111 00, Controller BAA im Entwurf. */
function state(values: Partial<ReviewStateDto> = {}): ReviewStateDto {
  return {
    controller: { id: "c1", status: "draft", version: 3 },
    actions: ["submit-phase-3"],
    findings: [],
    deviations: [],
    deviationCounts: {
      total: values.deviations?.length ?? 0,
      open: values.deviations?.filter((entry) => !entry.confirmed).length ?? 0,
    },
    canConfirm: false,
    canComment: true,
    canReadHistory: false,
    revisions: [],
    openComments: 0,
    projectTemplates: [],
    canConfirmTemplates: false,
    ...values,
  };
}

function reviewView(
  review: ReviewStateDto,
  client: QueryClient,
  panelOpen = true,
  gaDevice = "BAA",
) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <ReviewBar
          gaDevice={gaDevice}
          tenantId="t1"
          controllerId="c1"
          state={review}
          panelOpen={panelOpen}
          panelId="review"
          onTogglePanel={() => undefined}
        />
        {panelOpen ? (
          <ReviewPanel id="review" tenantId="t1" controllerId="c1" state={review} devices={[]} />
        ) : null}
      </Toaster>
    </QueryClientProvider>
  );
}

function show(review: ReviewStateDto, gaDevice = "BAA") {
  return render(reviewView(review, new QueryClient(), false, gaDevice));
}

const variant: ReviewStateDto["projectTemplates"][number] = {
  id: "pt1",
  version: 1,
  projectId: "p1",
  pattern: "AaaVerNN",
  variant: 2,
  label: "AaaVerNN · Variante 2",
  title: "Anlageteil Verzögerung",
  category: "Verzögerung",
  systemPart: "Aaa",
  apparatus: "Ver",
  position: "NN",
  revision: 1,
  baseVersion: 1,
  status: "open",
  confirmedAt: null,
  confirmedRevision: null,
  b4RequestId: null,
  deviceCount: 2,
  olderDeviceCount: 0,
  objects: [],
  changes: [{ kind: "removed", address: "AV01", fields: [] }],
  latestBase: null,
};

describe("Status und Übergänge (FA-701, FA-702)", () => {
  test("6.6 / T-12 – Zweck und Grenzen der EDE-Prüfausgabe vor dem Start erklären", async () => {
    const { container } = show(state());
    const trigger = screen.getByRole("button", { name: "EDE-Prüfausgabe" });
    trigger.focus();
    fireEvent.click(trigger);
    const modal = screen.getByRole("dialog", { name: "EDE-Prüfausgabe für BAA" });
    expect(modal.textContent).toContain("vier CSV-Dateien");
    expect(modal.textContent).toContain("gespeicherten Stand");
    expect(modal.textContent).toContain("Vorschläge");
    expect(modal.textContent).toContain("GMS");
    const cancel = screen.getByRole("button", { name: "Abbrechen" });
    expect(document.activeElement).toBe(cancel);
    expect(screen.getByRole("button", { name: "ZIP erstellen" })).toBeDefined();
    await expectAccessible(container);
    fireEvent.click(cancel);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole("button", { name: "CSV exportieren" })).toBeDefined();
  });
  test("FA-705 – beim Öffnen der Kommentare keine falsche Leermeldung zeigen", () => {
    const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    render(reviewView(state({ openComments: 1 }), client));
    fireEvent.click(screen.getByRole("button", { name: "Kommentare (1 offen)" }));
    expect(screen.queryByText("Keine offenen Kommentare")).toBeNull();
    expect(screen.getByText("Kommentare werden geladen …")).toBeDefined();
  });
  test("Einreichen mit blockierendem Fehler zeigt den Prüfbericht ohne Bestätigen", async () => {
    const { container } = show(
      state({
        findings: [
          {
            rule: "PR-16",
            severity: "blocks-submit-phase-3",
            message: "Für Anlageteil Raum/Zone fehlt die Raum-Nr.",
            hint: "Raum-Nr. am Feldgerät eintragen.",
            target: { fieldDevice: "B015_228_2111_BAA_R03Vtl14" },
          },
          {
            rule: "PR-15",
            severity: "blocks-submit-phase-5",
            message: "Offener Platzhalter: Alarm = High_Limit = ???.",
            hint: "Die Werte für ??? eintragen.",
            target: {},
          },
        ],
      }),
    );
    expect(screen.getByText("Entwurf")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Zur Prüfung einreichen" }));
    expect(screen.getByRole("alert").textContent).toContain("1 Fehler");
    expect(screen.getByRole("region", { name: "Blockierende Prüffehler" }).tabIndex).toBe(0);
    expect(screen.getByText("Für Anlageteil Raum/Zone fehlt die Raum-Nr.")).toBeDefined();
    // PR-15 blockiert erst die Abnahme (T-08), nicht Phase 3.
    expect(screen.queryByText(/Offener Platzhalter/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Zur Prüfung einreichen" })).toHaveLength(1);
    await expectAccessible(container);
  });

  test.each([
    [1, "1 Fehler blockiert die Einreichung (FA-702)."],
    [2, "2 Fehler blockieren die Einreichung (FA-702)."],
  ] as const)(
    "T-08 · Anzahl blockierender PR-15-Befunde bei der Abnahme (%i)",
    (count, message) => {
      const names = ["B015_228_1111_AAA_LuePue02_EE01", "B015_228_1111_AAA_AblReg01_AV03"].slice(
        0,
        count,
      );
      show(
        state({
          controller: { id: "c1", status: "execution-phase-5", version: 6 },
          actions: ["submit-phase-5"],
          findings: names.map((objectName) => ({
            rule: "PR-15",
            severity: "blocks-submit-phase-5",
            message: "Offener Platzhalter in der Bemerkung.",
            hint: "Die Werte für ??? eintragen.",
            target: { objectName },
          })),
        }),
        "AAA",
      );
      const action = "Zur Abnahme einreichen";
      fireEvent.click(screen.getByRole("button", { name: action }));
      const dialog = within(screen.getByRole("dialog", { name: action }));
      expect(dialog.getByRole("alert").textContent).toBe(message);
      expect(dialog.queryByRole("button", { name: action })).toBeNull();
      for (const object of names) {
        expect(dialog.getByText(object)).toBeDefined();
      }
    },
  );

  test("T-08 · ein einzelner PR-15-Befund hält die Planung nicht auf", () => {
    show(
      state({
        findings: [
          {
            rule: "PR-15",
            severity: "blocks-submit-phase-5",
            message: "Offener Platzhalter.",
            hint: "Wert nachführen.",
            target: {},
          },
        ],
      }),
    );
    const action = "Zur Prüfung einreichen";
    fireEvent.click(screen.getByRole("button", { name: action }));
    const dialog = within(screen.getByRole("dialog", { name: action }));
    expect(dialog.getByText(/1 weiterer Prüfbefund bleibt sichtbar\./)).toBeDefined();
    expect(dialog.getByRole("button", { name: action })).toBeDefined();
  });

  test("Freigabe schlägt den Revisionsnamen vor und nennt offene Abweichungen (FA-703, PR-18)", () => {
    const review = state({
      controller: { id: "c1", status: "review-phase-3", version: 4 },
      actions: ["release-phase-3", "reject-phase-3"],
      projectTemplates: [variant],
      deviations: [
        {
          objectId: "o1",
          objectVersion: 4,
          objectName: "B015_228_2111_BAA_R03Vtl14_AO01",
          fieldDevice: "B015_228_2111_BAA_R03Vtl14",
          field: "gmsVisible",
          display: "false",
          confirmed: false,
        },
      ],
    });
    const client = pagedClient(review.deviations);
    const view = render(reviewView(review, client));
    fireEvent.click(screen.getByRole("button", { name: "Abweichungen (2 offen)" }));
    expect(screen.getByText("Offen · Objektabweichungen: 1 · Varianten: 1")).toBeDefined();
    expect(screen.getByText("2 (Objektabweichungen: 1 · Varianten: 1)")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Freigeben" }));
    expect(screen.getByLabelText<HTMLInputElement>("Name der Revision *").value).toBe(
      "Rev. A Freigabe Phase 3",
    );
    expect(screen.getByText(/2 Abweichungen sind noch nicht bestätigt/)).toBeDefined();
    // Aktualisierter Serverstand nach Bestätigung der Variante (FA-707).
    view.rerender(
      reviewView(
        {
          ...review,
          projectTemplates: review.projectTemplates.map((entry) => ({
            ...entry,
            status: "confirmed",
          })),
        },
        client,
      ),
    );
    expect(screen.getByText("1 (Objektabweichungen: 1 · Varianten: 0)")).toBeDefined();
    expect(screen.getByText("Abweichungen (1 offen)")).toBeDefined();
    expect(screen.getByText("Offen · Objektabweichungen: 1 · Varianten: 0")).toBeDefined();
    expect(screen.getByText(/1 Abweichung ist noch nicht bestätigt/)).toBeDefined();
  });
});

test("FA-822 · Abnahmedialog bindet Bestätigung an die angezeigte Prüfbasis", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const { queryKey } = acceptanceQuery({ tenantId: "t1", controllerId: "c1" });
  const receipt = {
    token: "a",
    owner: true,
    required: true,
    open: 1,
    blocked: 1,
    overdue: 0,
    blocks: ["Ventil · Kritischer Mangel offen."],
    sources: [{ id: "sps", name: "Übergabe A", version: 3 }],
    items: [],
    coverage: [],
    criteria: {
      version: 2,
      sourceId: "sps",
      reference: "Prüfplan 228",
      kinds: ["device"],
      allowMajor: false,
    },
  };
  const set = (data: typeof receipt) => client.setQueryData<unknown>([...queryKey], data);
  set(receipt);
  const rendered = render(
    reviewView(
      state({
        controller: { id: "c1", version: 6, status: "review-phase-5" },
        actions: ["accept"],
      }),
      client,
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Abnehmen" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(await dialog.findByText(/Kritischer Mangel offen/)).toBeTruthy();
  const confirm = () => dialog.getByRole("button", { name: "Abnehmen" });
  expect(confirm().hasAttribute("disabled")).toBe(true);
  const allowed = { ...receipt, token: "b", blocked: 0, blocks: [] };
  act(() => {
    set(allowed);
  });
  fireEvent.click(await dialog.findByRole("switch", { name: /Stand geprüft/ }));
  expect(confirm().hasAttribute("disabled")).toBe(false);
  act(() => {
    set({ ...allowed, token: "c", criteria: { ...allowed.criteria, reference: "Prüfplan 229" } });
  });
  expect(await dialog.findByText(/Prüfplan 229/)).toBeTruthy();
  expect(confirm().hasAttribute("disabled")).toBe(true);
  rendered.rerender(
    reviewView(
      state({ controller: { id: "c1", version: 7, status: "execution-phase-5" }, actions: [] }),
      client,
      false,
    ),
  );
  expect(screen.queryByRole("button", { name: "Abnehmen" })).toBeNull();
});

function pagedClient(entries: ReviewStateDto["deviations"]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  for (const onlyOpen of [true, false]) {
    const filtered = entries.filter((entry) => !onlyOpen || !entry.confirmed);
    for (let offset = 0; offset < filtered.length; offset += REVIEW_PAGE_SIZE) {
      client.setQueryData(deviationPageQuery("t1", "c1", onlyOpen, offset).queryKey, {
        counts: { total: entries.length, open: entries.filter((entry) => !entry.confirmed).length },
        rows: filtered.slice(offset, offset + REVIEW_PAGE_SIZE),
      });
    }
  }
  return client;
}

function objectDifferences(total: number): ReviewStateDto["deviations"] {
  return Array.from({ length: total }, (_, index) => {
    const fieldDevice = "B015_228_2111_BAA_R03Ver" + (21 + Math.floor(index / 99));
    return {
      objectId: "object-" + (index + 1),
      objectVersion: 4,
      objectName: fieldDevice + "_AV" + String((index % 99) + 1).padStart(2, "0"),
      fieldDevice,
      field: "gmsVisible" as const,
      display: "false",
      confirmed: false,
    };
  });
}

test("PR-18, T-16 · eine offene Variante bleibt trotz null Objektabweichungen sichtbar", () => {
  const client = new QueryClient();
  render(reviewView(state({ projectTemplates: [variant], canConfirmTemplates: true }), client));
  fireEvent.click(screen.getByRole("button", { name: "Abweichungen (1 offen)" }));
  expect(screen.getByText("Offen · Objektabweichungen: 0 · Varianten: 1")).toBeDefined();
  const row = within(screen.getByRole("row", { name: /AaaVerNN · Variante 2/ }));
  expect(row.getByText("AV01 entfernt")).toBeDefined();
  expect(row.getByText("2")).toBeDefined();
  expect(row.getByRole("button", { name: "AaaVerNN · Variante 2 bestätigen" })).toBeDefined();
  expect(screen.queryByText("Keine Abweichungen")).toBeNull();
});

test("PR-18 · lesend alle 277 Einträge erreichen und nach Live-Änderung auf der letzten verfügbaren Seite bleiben", () => {
  const entries = objectDifferences(277);
  const client = pagedClient(entries);
  const review = state({ deviations: entries, canReadHistory: false, canComment: false });
  const view = render(reviewView(review, client));
  fireEvent.click(screen.getByRole("button", { name: "Abweichungen (277 offen)" }));
  expect(screen.queryByText(/zuerst diese/)).toBeNull();
  const page = () => within(view.getByRole("navigation", { name: "Objektabweichungen" }));
  expect(page().getByText("1–200 von 277")).toBeDefined();
  const table = () => within(view.getByRole("table", { name: "Objektabweichungen" }));
  expect(table().queryByText(/Ver23_AV03$/)).toBeNull();
  fireEvent.click(page().getByRole("button", { name: "Weiter" }));
  expect(page().getByText("201–277 von 277")).toBeDefined();
  expect(table().getByText(/Ver23_AV79$/)).toBeDefined();
  expect(table().queryByRole("button", { name: /bestätigen/i })).toBeNull();
  fireEvent.click(page().getByRole("button", { name: "Zurück" }));
  expect(table().getByText(/Ver21_AV01$/)).toBeDefined();
  fireEvent.click(page().getByRole("button", { name: "Weiter" }));
  fireEvent.click(screen.getByRole("button", { name: "Alle (277)" }));
  expect(page().getByText("1–200 von 277")).toBeDefined();
  const list = () => view.getByRole("region", { name: "Objektabweichungen" });
  list().scrollTop = 480;
  fireEvent.click(view.getByRole("button", { name: "Offen (277)" }));
  expect(list().scrollTop).toBe(0);
  fireEvent.click(page().getByRole("button", { name: "Weiter" }));
  const shorter = entries.slice(0, 7);
  client.setQueryData(deviationPageQuery("t1", "c1", true, 0).queryKey, {
    counts: { total: 7, open: 7 },
    rows: shorter,
  });
  view.rerender(
    reviewView(
      state({ ...review, deviations: shorter, deviationCounts: { open: 7, total: 7 } }),
      client,
    ),
  );
  expect(table().getByText(/Ver21_AV07$/)).toBeDefined();
  expect(screen.queryByRole("navigation", { name: "Objektabweichungen" })).toBeNull();
  client.setQueryData(deviationPageQuery("t1", "c1", true, 0).queryKey, {
    counts: { total: 277, open: 277 },
    rows: entries.slice(0, 200),
  });
  view.rerender(reviewView(review, client));
  expect(page().getByText("1–200 von 277")).toBeDefined();
});

test("PR-18 · Sammelbestätigung schickt nur sichtbare offene Einträge der gewählten Seite", async () => {
  const send = vi.fn(async (req: Request) =>
    req.method === "POST"
      ? Response.json({ confirmed: 2 })
      : Response.json({ counts: { total: 203, open: 200 }, rows: [] }),
  );
  vi.stubGlobal("fetch", send);
  const entries = objectDifferences(203).map((entry, index) => ({
    ...entry,
    confirmed: index === 201,
  }));
  const client = pagedClient(entries);
  render(reviewView(state({ deviations: entries, canConfirm: true, canComment: false }), client));
  fireEvent.click(screen.getByRole("button", { name: "Abweichungen (202 offen)" }));
  fireEvent.click(screen.getByText("Alle (203)"));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Objektabweichungen" })).getByRole("button", {
      name: "Weiter",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Angezeigte 2 bestätigen" }));
  const posts = () => send.mock.calls.filter(([req]) => req.method === "POST");
  await waitFor(() => expect(posts()).toHaveLength(1));
  const request = posts()[0]?.[0];
  expect(request?.url).toContain("/controllers/c1/deviation-confirmations");
  expect(request?.method).toBe("POST");
  expect(await request?.json()).toEqual({
    items: [
      { objectId: "object-201", field: "gmsVisible", objectVersion: 4 },
      { objectId: "object-203", field: "gmsVisible", objectVersion: 4 },
    ],
  });
});

test("FA-703 · Revisionsvergleich zeigt auch entfernte Objekte nach Zeile 200 und startet bei Wechsel vorn", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const rev = {
    id: "rev1",
    name: "Freigabe",
    number: 1,
    status: "released-phase-3" as const,
    createdAt: "2026-01-01T00:00:00.000Z",
    objectCount: 210,
    b5Exportable: true,
  };
  const rev2 = { ...rev, id: "rev2", number: 2, name: "Abnahme" };
  for (const from of [rev, rev2]) {
    for (const offset of [0, 200]) {
      client.setQueryData<unknown>(
        [...comparisonQuery("t1", "c1", from.id, undefined, offset).queryKey],
        {
          totals: { added: 200, removed: 1, changed: 0 },
          from,
          to: { id: null, name: "Aktuell" },
          added:
            offset === 0
              ? objectDifferences(200).map((row) => ({
                  id: row.objectId,
                  objectName: row.objectName,
                  description: from.name,
                }))
              : [],
          removed:
            offset === 0
              ? []
              : [
                  {
                    id: "last",
                    objectName: "B015_228_2111_BAA_R03Ver21_AI01",
                    description: "Regler",
                  },
                ],
          changed: [],
        },
      );
    }
  }
  render(reviewView(state({ revisions: [rev, rev2] }), client));
  fireEvent.click(screen.getByRole("button", { name: "Revisionen (2)" }));
  const pages = within(screen.getByRole("navigation", { name: "Revisionsvergleich" }));
  fireEvent.click(pages.getByRole("button", { name: "Weiter" }));
  expect(pages.getByText("201 von 201")).toBeDefined();
  expect(screen.getByText("entfernt")).toBeDefined();
  expect(screen.getByText(/Ver21_AI01$/)).toBeDefined();
  fireEvent.change(screen.getByLabelText("Vergleichen von"), { target: { value: rev.id } });
  expect(await screen.findByText("1–200 von 201")).toBeDefined();
  expect(screen.queryByText(/Ver21_AI01$/)).toBeNull();
});

test.each([false, true])(
  "PR-18 · kürzere Serverantwort beim Blättern erneuert die Übersicht ohne Live-Ereignis (Netzfehler %s)",
  async (interrupted) => {
    const original = state({
      deviationCounts: { total: 201, open: 201 },
      canComment: false,
      canConfirm: true,
    });
    const updated = state({ ...original, deviationCounts: { total: 201, open: 1 } });
    const entries = objectDifferences(201);
    const client = pagedClient(entries);
    const options = reviewStateQuery("t1", "c1");
    client.setQueryData(options.queryKey, original);
    client.setQueryDefaults(options.queryKey, { retry: false });
    let online = !interrupted;
    client.removeQueries({ queryKey: deviationPageQuery("t1", "c1", true, 200).queryKey });
    const send = vi.fn(async (req: Request) => {
      const url = new URL(req.url);
      if (!online && url.pathname.endsWith("/review")) {
        return Response.json({ code: "SERVICE_UNAVAILABLE" }, { status: 503 });
      }
      return url.pathname.endsWith("/review")
        ? Response.json(updated)
        : Response.json({
            counts: updated.deviationCounts,
            rows: url.searchParams.get("offset") === "0" ? entries.slice(-1) : [],
          });
    });
    vi.stubGlobal("fetch", send);
    function LiveReview() {
      const query = useQuery(options, client);
      return reviewView(query.data ?? original, client);
    }
    render(<LiveReview />);
    fireEvent.click(screen.getByRole("button", { name: "Abweichungen (201 offen)" }));
    fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
    if (interrupted) {
      const retry = await screen.findByRole("button", { name: "Prüfstand erneut laden" });
      expect(screen.queryByRole("button", { name: /Angezeigte/ })).toBeNull();
      online = true;
      fireEvent.click(retry);
    }
    await screen.findByText("Offen (1)");
    expect(await screen.findByText(/Ver23_AV03$/)).toBeDefined();
    expect(screen.getByText("Angezeigte Abweichung bestätigen")).toBeDefined();
    expect(screen.queryByRole("navigation", { name: "Objektabweichungen" })).toBeNull();
    expect(send.mock.calls.every(([request]) => request.method === "GET")).toBe(true);
  },
);

test("FA-703 · Vergleich mit dem Arbeitsstand schrumpft beim Wechsel auf Seite 2", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const rev = {
    id: "rev1",
    name: "Freigabe",
    number: 1,
    status: "released-phase-3" as const,
    createdAt: "2026-01-01T00:00:00.000Z",
    objectCount: 210,
    b5Exportable: true,
  };
  const entry = {
    id: "last",
    objectName: "B015_228_2111_BAA_R03Ver21_AI01",
    description: "Regler",
  };
  const comparison = {
    from: rev,
    to: { id: null, name: "Aktuell" },
    added: [],
    removed: [],
    changed: [],
  };
  client.setQueryData<unknown>([...comparisonQuery("t1", "c1", rev.id, undefined).queryKey], {
    ...comparison,
    totals: { added: 200, removed: 1, changed: 0 },
    added: objectDifferences(200).map((row) => ({
      id: row.objectId,
      objectName: row.objectName,
      description: rev.name,
    })),
  });
  vi.stubGlobal("fetch", async (req: Request) =>
    Response.json({
      ...comparison,
      totals: { added: 0, removed: 1, changed: 0 },
      removed: new URL(req.url).searchParams.get("offset") === "0" ? [entry] : [],
    }),
  );
  render(reviewView(state({ revisions: [rev] }), client));
  fireEvent.click(screen.getByRole("button", { name: "Revisionen (1)" }));
  fireEvent.click(screen.getByRole("button", { name: "Weiter" }));
  expect(await screen.findByText(entry.objectName)).toBeDefined();
  expect(screen.getByText(/0 hinzugefügt, 1 entfernt/)).toBeDefined();
  expect(screen.queryByRole("navigation", { name: "Revisionsvergleich" })).toBeNull();
});
