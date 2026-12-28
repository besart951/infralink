import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { catalogVersionQuery } from "../../api/catalog-queries.ts";
import { Toaster } from "../../feedback/toaster.tsx";
import { CatalogVersions } from "./CatalogVersions.tsx";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openPump() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const version = {
    id: "v",
    status: "draft" as const,
    label: "Testpumpe",
    version: 3,
    number: 5,
    publishedAt: null,
  };
  const first = {
    type: "BI" as const,
    address: 1,
    textFix: "Betrieb",
    optional: false,
    hwPoints: { DI: 1 },
    gmsVisible: true,
    responsibility: "P" as const,
    remark: "Bestehend",
  };
  const template = {
    pattern: "AaaPueNN",
    systemPart: "Aaa",
    apparatus: "Pue",
    position: "NN",
    title: "Pumpe",
    category: "Test",
    version: 1,
    objects: [first],
  };
  const content = {
    version,
    templates: [template],
    combinations: [],
    systemParts: [],
    apparatus: [],
    stateTexts: [],
    notificationClasses: [{ number: 98, name: "Störung", category: "B3" }],
    plantCodeRanges: [],
  };
  const writes: Array<unknown> = [];
  vi.stubGlobal("fetch", async (request: Request) => {
    if (request.method === "PUT") {
      writes.push(await request.json());
      return Response.json(template);
    }
    return Response.json(request.url.endsWith("/catalog-versions") ? [version] : content);
  });
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <CatalogVersions tenantId="t" manage />
      </Toaster>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "«Testpumpe» anzeigen" }));
  fireEvent.click(await screen.findByRole("button", { name: "Vorlage AaaPueNN bearbeiten" }));
  return { client, content, version, first, writes };
}

test("T-09, FA-401 · Editor vergibt eine freie Adresse, blockiert Dubletten und speichert die Vorlage gemeinsam", async () => {
  const { first, writes } = await openPump();
  fireEvent.click(screen.getByRole("button", { name: "Objekt hinzufügen" }));
  const type = screen.getByLabelText("Typ von BI02");
  expect(document.activeElement).toBe(type);
  const addr = screen.getByLabelText("Adresse von BI02");
  const save = screen.getByRole("button", { name: "Speichern" });
  fireEvent.change(addr, { target: { value: "1" } });
  expect(screen.getByText(/Adresse BI01 kommt mehrfach vor/)).toBeTruthy();
  expect(save.hasAttribute("disabled")).toBe(true);
  fireEvent.change(addr, { target: { value: "100" } });
  expect(screen.getByText(/Adresse BI100 ist ungültig/)).toBeTruthy();
  fireEvent.change(type, { target: { value: "NC" } });
  fireEvent.change(screen.getByLabelText("Adresse von NC098"), { target: { value: "123" } });
  expect(screen.getByText(/NC123.*B3/)).toBeTruthy();
  expect(save.hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText("Adresse von NC123"), { target: { value: "98" } });
  fireEvent.change(screen.getByLabelText("Text-Fix von NC098"), {
    target: { value: "Zusätzliche Meldung" },
  });
  expect(writes).toHaveLength(0);
  expect(save.hasAttribute("disabled")).toBe(false);
  fireEvent.click(save);
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({
    version: 3,
    objects: [first, { type: "NC", address: 98, textFix: "Zusätzliche Meldung" }],
  });
});

test("FA-708 · fremde Entwurfsänderung hebt die eigene Versionsprüfung nicht auf", async () => {
  const { client, content, version, writes } = await openPump();
  const title = screen.getByLabelText(/Bezeichnung/);
  fireEvent.change(title, { target: { value: "Lokale Eingabe" } });
  client.setQueryData(catalogVersionQuery("t", "v").queryKey, {
    ...content,
    version: { ...version, version: 4 },
  });
  await screen.findByText(/Katalogentwurf hat sich geändert/);
  expect(screen.getByDisplayValue("Lokale Eingabe")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Speichern" }).hasAttribute("disabled")).toBe(true);
  expect(writes).toHaveLength(0);
});

test("PR-20 · falsche Hardwarezahl am Objekt bleibt korrigierbar und wird nie zu null", async () => {
  const { writes } = await openPump();
  const count = screen.getByLabelText("DI von BI01");
  const save = screen.getByRole("button", { name: "Speichern" });
  for (const value of ["eins", "1e2", "-1", "1.5", "32768"]) {
    fireEvent.change(count, { target: { value } });
    expect(screen.getByDisplayValue(value)).toBe(count);
    expect(count.getAttribute("aria-invalid")).toBe("true");
    expect(count.getAttribute("data-dirty")).toBe("true");
    expect(count.getAttribute("aria-describedby")).toBe(screen.getByText(/HW-Punkte bei BI01/).id);
    expect(save.hasAttribute("disabled")).toBe(true);
  }
  fireEvent.change(count, { target: { value: "3" } });
  expect(save.hasAttribute("disabled")).toBe(false);
  expect(count.getAttribute("aria-invalid")).toBe("false");
  fireEvent.click(save);
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0]).toMatchObject({ objects: [{ hwPoints: { DI: 3 } }] });
});
