import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, test } from "vite-plus/test";
import type { ReviewStateDto } from "../../api/review-queries.ts";
import { Toaster } from "../../feedback/toaster.tsx";
import { expectAccessible } from "../../test/accessibility.ts";
import { ReviewBar } from "./ReviewBar.tsx";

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

function show(review: ReviewStateDto) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Toaster>
        <ReviewBar
          tenantId="t1"
          controllerId="c1"
          state={review}
          panelOpen={false}
          panelId="review"
          onTogglePanel={() => undefined}
        />
      </Toaster>
    </QueryClientProvider>,
  );
}

describe("Status und Übergänge (FA-701, FA-702)", () => {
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
    show(
      state({
        controller: { id: "c1", status: "review-phase-3", version: 4 },
        actions: ["release-phase-3", "reject-phase-3"],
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
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Freigeben" }));
    expect(screen.getByLabelText<HTMLInputElement>("Name der Revision *").value).toBe(
      "Rev. A Freigabe Phase 3",
    );
    expect(screen.getByText(/1 Abweichung ist noch nicht bestätigt/)).toBeDefined();
  });
});
