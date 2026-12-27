import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, cleanup, screen } from "@testing-library/react";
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

test("FA-555 · alle Vorlagen ab der 41. Position sind auch ohne die genaue Suchbezeichnung erreichbar", async () => {
  const user = userEvent.setup();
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
      number: 1,
      label: "Beilage B5 Kontrolle",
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
