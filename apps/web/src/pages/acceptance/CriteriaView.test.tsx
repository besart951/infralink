import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";
import type { AcceptanceView } from "../../api/acceptance-queries.ts";
import { CriteriaView } from "./CriteriaView.tsx";

test("FA-822 · T-30 · Die Bauherrschaft gibt Kriterien erst in der geöffneten Folgerevision erneut frei", () => {
  const approve = vi.fn();
  const stamp = { version: 1, by: "konto", author: "Bauherrschaft", at: "2026-12-20T10:00:00Z" };
  const criteria: NonNullable<AcceptanceView["criteria"]> = {
    version: 1,
    sourceId: "v3",
    reference: "Prüfplan B",
    kinds: ["device"],
    allowMajor: false,
  };
  const view: AcceptanceView = {
    token: "abgenommen",
    projectId: "technik",
    owner: true,
    required: true,
    accepted: true,
    canReport: true,
    team: [],
    items: [],
    total: 0,
    open: 0,
    overdue: 0,
    blocked: 0,
    blocks: [],
    sources: [
      {
        id: "v3",
        name: "Montage",
        version: 3,
        revisionNumber: null,
        savedAt: stamp.at,
        projectId: "technik",
        projectName: "Projekt",
        controllerName: "BAA",
      },
    ],
    criteria,
    coverage: [{ kind: "device", total: 1, open: 0 }],
    previewId: "v3",
    preview: [],
    releases: [{ ...stamp, criteria }],
    receipts: [
      {
        ...stamp,
        version: 2,
        name: "Abnahme B",
        revision: 1,
        criteria,
        coverage: [],
        items: [],
        rounds: [],
      },
    ],
  };
  const result = render(<CriteriaView view={view} approve={approve} />);
  expect(screen.queryByRole("button", { name: /freigeben/i })).toBeNull();
  expect(screen.getByText(/Freigaben und Abnahmen/)).toBeTruthy();
  const reopened = { ...view, accepted: false, criteria: null, coverage: [], token: "geöffnet" };
  result.rerender(<CriteriaView view={reopened} approve={approve} />);
  expect(screen.getByText(/erneut freigeben/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Prüfkriterien freigeben" }));
  expect(approve).toHaveBeenCalledTimes(1);
  result.rerender(<CriteriaView view={{ ...reopened, owner: false }} approve={approve} />);
  expect(screen.queryByRole("button", { name: /freigeben/i })).toBeNull();
  result.unmount();
});
