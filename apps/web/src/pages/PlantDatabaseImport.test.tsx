import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { Toaster } from "../feedback/toaster.tsx";
import { PlantDatabaseImport } from "./PlantDatabaseImport.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("FA-202, FA-601 #237: doppelte Nummern erscheinen nur in Fehlern, die letzte Excel-Zeile bleibt erreichbar", async () => {
  const conflicts = Array.from({ length: 201 }, (_, i) => ({
    number: "228 2111",
    row: i + 10,
    name: "Doppelte Zuordnung",
    action: "conflict",
    issue: "Markierung",
    changes: [],
  }));
  const errors = conflicts.map((entry) => ({
    row: entry.row,
    message: "Konflikt in Zeile " + entry.row,
  }));
  const checksum = "a".repeat(64);
  const report = {
    checksum,
    applied: false,
    summary: {
      buildingGroups: 0,
      iwsCodes: 0,
      cabinets: { create: 0, update: 0, unchanged: 1 },
      plants: { create: 0, update: 1, unchanged: 1, conflict: 201 },
      marked: 0,
      missing: 0,
      errors: 201,
    },
    cabinets: [],
    plants: [
      ...conflicts,
      {
        ...conflicts[0],
        row: 3,
        name: "Gültige Anlage",
        issue: null,
        action: "update",
        changes: ["name"],
      },
    ],
    missing: [],
    errors,
  };
  const sent: Array<string | null> = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/preview")) {
      return Response.json(report);
    }
    sent.push(url.searchParams.get("checksum"));
    return Response.json(
      { code: "VERSION_CONFLICT", message: "Bitte erneut prüfen." },
      { status: 409 },
    );
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Toaster>
        <PlantDatabaseImport tenantId="t" />
      </Toaster>
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText("Datei"), {
    target: { files: [new File(["test"], "anlagen.xlsx")] },
  });
  fireEvent.click(screen.getByRole("button", { name: "Prüfen" }));
  expect(await screen.findByText("Konflikt in Zeile 10")).toBeTruthy();
  expect(screen.queryByText("Konflikt in Zeile 210")).toBeNull();
  const pager = within(screen.getByRole("navigation", { name: "Fehler" }));
  fireEvent.click(pager.getByRole("button", { name: "Weiter" }));
  expect(screen.getByText("Konflikt in Zeile 210")).toBeTruthy();
  expect(screen.queryByText("Konflikt in Zeile 10")).toBeNull();
  fireEvent.click(pager.getByRole("button", { name: "Zurück" }));
  expect(screen.getByText("Konflikt in Zeile 10")).toBeTruthy();
  expect(screen.queryAllByText("Doppelte Zuordnung")).toHaveLength(0);
  expect(screen.getByText("Gültige Anlage")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Markiert übernommen" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Übernehmen" }));
  await screen.findByText("Bitte erneut prüfen.");
  expect(sent).toEqual([checksum]);
  expect(screen.queryByRole("button", { name: "Übernehmen" })).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Prüfen" }).disabled).toBe(false);
});
