import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, cleanup, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { currentCatalogQuery } from "../api/catalog-queries.ts";
import { afterEach, describe, expect, test } from "vite-plus/test";
import { cardObjects, CatalogPanel } from "./CatalogPanel.tsx";

afterEach(cleanup);

describe("Vorlagen-Bibliothek (FA-555, FA-408)", () => {
  test("Adresse zweistellig, NC dreistellig, Einheit am Text", () => {
    const objects = cardObjects({
      pattern: "AaaTemNN",
      title: "Anlageteil Temperatur",
      category: "Temperatur",
      version: 1,
      systemPart: "Aaa",
      apparatus: "Tem",
      position: "NN",
      objects: [
        {
          type: "AI",
          address: 1,
          textFix: "Istwert",
          hwPoints: { AI: 1 },
          unit: "°C",
          gmsVisible: true,
          optional: false,
          responsibility: "P",
        },
        {
          type: "NC",
          address: 7,
          textFix: "Meldeklasse",
          hwPoints: {},
          gmsVisible: true,
          optional: true,
          responsibility: "P",
        },
      ],
    });
    expect(objects).toEqual([
      { type: "AI", address: "AI01", text: "Istwert [°C]", optional: false },
      { type: "NC", address: "NC007", text: "Meldeklasse", optional: true },
    ]);
  });
});

function showCatalog(label = "Beilage B5 Kontrolle", number = 1) {
  const templates = Array.from({ length: 41 }, (_, index) => ({
    pattern: "Pue" + (index + 1),
    title: "Pumpe " + (index + 1),
    category: "Pumpe",
    version: 1,
    systemPart: "Aaa",
    apparatus: "Pue",
    position: "NN",
    objects: [],
  }));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(currentCatalogQuery("t").queryKey, {
    version: {
      id: "v1",
      number,
      label,
      publishedAt: "2026-01-01T00:00:00Z",
      status: "published",
      version: 1,
    },
    notificationClasses: [],
    stateTexts: [],
    systemParts: [],
    apparatus: [],
    plantCodeRanges: [],
    combinations: [],
    templates,
  });
  render(
    <QueryClientProvider client={client}>
      <CatalogPanel tenantId="t" />
    </QueryClientProvider>,
  );
  return client;
}
test("FA-555 · alle Vorlagen ab der 41. Position sind auch ohne die genaue Suchbezeichnung erreichbar", async () => {
  const user = userEvent.setup();
  showCatalog();
  expect(screen.getByText("Kontrolle · 41 Vorlagen")).toBeDefined();
  expect(screen.queryByRole("button", { name: /Pue41/ })).toBeNull();
  await user.click(screen.getByRole("button", { name: /Weitere Vorlagen/ }));
  const more = screen.getByRole("button", { name: /Pue41/ });
  expect(document.activeElement).toBe(more);
  await user.keyboard("{Enter}");
  expect(more.getAttribute("aria-expanded")).toBe("true");
  const announcements = screen.getByRole("status");
  await user.type(screen.getByRole("searchbox"), "Pue41");
  expect(screen.getByRole("status")).toBe(announcements);
  expect(screen.queryByRole("button", { name: /Weitere Vorlagen/ })).toBeNull();
  expect(screen.getByRole("status").textContent).toMatch(/1 Vorlage$/);
});

test("FA-555, FA-407 · langer Katalogstand bleibt lesbar, Suche und Kategorie bleiben erhalten", async () => {
  const user = userEvent.setup();
  const label = "Beilage B5 Kontrolle" + " + B4 AnlSol (4211–4299)".repeat(18);
  const client = showCatalog(label, 46);
  const title = screen.getByRole("heading", { name: "AT Funktionen" });
  const summary = screen.getByText("Version 46 · 41 Vorlagen");
  const details = summary.closest("details");
  expect(title).toBeDefined();
  expect(summary.tagName).toBe("SUMMARY");
  expect(details?.open).toBe(false);
  const filter = screen.getByRole("button", { name: "Pumpe" });
  const search = screen.getByRole("searchbox");
  await user.click(filter);
  await user.type(search, "Pue41");
  expect(screen.getByRole("status").textContent).toMatch(/1 Vorlage$/);
  // jsdom simuliert die native Aktivierung von summary mit Enter und Leertaste nicht.
  // Diese Tasten prüfen wir in Chromium, hier die Aktion und den Fokuserhalt.
  summary.focus();
  await user.click(summary);
  expect(details?.open).toBe(true);
  expect(details?.contains(screen.getByText(label))).toBe(true);
  const key = currentCatalogQuery("t").queryKey;
  const updated = "Z".repeat(512);
  act(() => {
    client.setQueryData(key, (old) =>
      old ? { ...old, version: { ...old.version, number: 48, label: updated } } : old,
    );
  });
  expect(await screen.findByText("Version 48 · 41 Vorlagen")).toBe(summary);
  expect(screen.getByText(updated)).toBeDefined();
  expect(document.activeElement).toBe(summary);
  await user.click(summary);
  expect(details?.open).toBe(false);
  expect(document.activeElement).toBe(summary);
  act(() => {
    client.setQueryData(key, (old) =>
      old ? { ...old, version: { ...old.version, number: 49, label: "Beilage B5 Neu" } } : old,
    );
  });
  expect(await screen.findByText("Neu · 41 Vorlagen")).toBeDefined();
  expect(document.activeElement).toBe(search);
  expect(screen.getByDisplayValue("Pue41")).toBe(search);
  expect(filter.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("status").textContent).toMatch(/1 Vorlage$/);
});
