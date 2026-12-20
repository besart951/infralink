import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test } from "vite-plus/test";
import type { ReviewStateDto } from "../../api/review-queries.ts";
import { Toaster } from "../../feedback/toaster.tsx";
import { expectAccessible } from "../../test/accessibility.ts";
import { ReviewBar } from "./ReviewBar.tsx";
import { ReviewPanel } from "./ReviewPanel.tsx";

afterEach(cleanup);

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

function reviewView(review: ReviewStateDto, client: QueryClient, panelOpen = true) {
  return (
    <QueryClientProvider client={client}>
      <Toaster>
        <ReviewBar
          gaDevice="BAA"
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

function show(review: ReviewStateDto) {
  return render(reviewView(review, new QueryClient(), false));
}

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
    expect(screen.getByText("Für Anlageteil Raum/Zone fehlt die Raum-Nr.")).toBeDefined();
    // PR-15 blockiert erst die Abnahme (T-08), nicht Phase 3.
    expect(screen.queryByText(/Offener Platzhalter/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "Zur Prüfung einreichen" })).toHaveLength(1);
    await expectAccessible(container);
  });

  test("Freigabe schlägt den Revisionsnamen vor und nennt offene Abweichungen (FA-703, PR-18)", () => {
    const review = state({
      controller: { id: "c1", status: "review-phase-3", version: 4 },
      actions: ["release-phase-3", "reject-phase-3"],
      projectTemplates: [
        {
          id: "pt1",
          version: 1,
          projectId: "p1",
          pattern: "AaaVtlNN",
          variant: 2,
          label: "Variante 2",
          title: "Ventil",
          category: "Ventil",
          systemPart: "Aaa",
          apparatus: "Vtl",
          position: "NN",
          revision: 1,
          baseVersion: 1,
          status: "open",
          confirmedAt: null,
          confirmedRevision: null,
          b4RequestId: null,
          deviceCount: 5,
          olderDeviceCount: 0,
          objects: [],
          changes: [],
          latestBase: null,
        },
      ],
      deviations: [
        {
          objectId: "o1",
          objectName: "B015_228_2111_BAA_R03Vtl14_AO01",
          fieldDevice: "B015_228_2111_BAA_R03Vtl14",
          field: "gmsVisible",
          display: "false",
          confirmed: false,
        },
      ],
    });
    const client = new QueryClient();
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
