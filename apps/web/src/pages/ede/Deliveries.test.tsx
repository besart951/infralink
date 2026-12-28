import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { test, expect, afterEach, vi } from "vite-plus/test";
import { Deliveries } from "./Deliveries.tsx";
import { deliveryKey } from "../../api/delivery-queries.ts";
import type { DeliveryOverview } from "../../api/delivery-queries.ts";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function showModal(this: HTMLDialogElement) {
  this.setAttribute("open", "");
}
function close(this: HTMLDialogElement) {
  this.removeAttribute("open");
}
const controller = {
  controller: "AAA",
  deviceInstance: 1_500_228,
  revision: { name: "Rev. A", number: 0 },
  format: { layout: "2.3", status: "proposal", edition: 1, encoding: "utf8", delimiter: ";" },
};
const prepared = {
  ...controller,
  createdAt: "2026-12-27T11:22:33Z",
  version: 1,
  checksum: "a".repeat(64),
  count: 663,
  author: "Test Planer",
  files: ["EDE", "Units", "StateTexts", "ObjTypes"].map((name) => ({
    name: "AAA_" + name + ".csv",
    checksum: "b".repeat(64),
    bytes: 775,
  })),
  approval: null,
};
const assignment = {
  type: "AI",
  objectName: "B015_228_1111_AAA_AblTem01_AI01",
  instanceNumber: 27,
  importVersion: 1,
  unitCode: 62,
  stateTexts: [],
};
function mount(canRelease: boolean, nextPage?: Promise<void>, released = false) {
  HTMLDialogElement.prototype.showModal ??= showModal;
  HTMLDialogElement.prototype.close ??= close;
  let approval: { author: string; createdAt: string } | null = released
    ? { author: "Test MTE", createdAt: "2026-12-27T12:24:00Z" }
    : null;
  const requests: Array<string> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname;
      requests.push(request.method + " " + path);
      if (path.endsWith("/release")) {
        approval = { author: "Test MTE", createdAt: "2026-12-27T12:24:00Z" };
        return Response.json({ ...prepared, approval }, { status: 201 });
      }
      if (path.endsWith("/1")) {
        if (new URL(request.url).searchParams.get("offset") === "50") {
          await nextPage;
        }
        return Response.json({
          ...prepared,
          approval,
          assignments: [assignment],
          sources: [{ version: 1, kind: "sps", revision: "SPS 9", checksum: "c".repeat(64) }],
        });
      }
      return Response.json({
        ...controller,
        revision: { number: 1, name: "Rev. A" },
        total: 664,
        confirmed: 663,
        canPrepare: true,
        canRelease,
        deliveries: [{ ...prepared, approval }],
      });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Deliveries tenantId="t" controllerId="c" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "EDE-Lieferungen" }));
  return { client, requests };
}
test("FA-824 · Planer sieht den gespeicherten Stand mit 663 Objekten bei 664 im Arbeitsstand und kann nicht freigeben", async () => {
  mount(false);
  expect(await screen.findByText(/663 von 664 bestätigt/)).toBeDefined();
  expect(await screen.findByText("AAA_Units.csv")).toBeDefined();
  expect(screen.getByText(/SPS-Revision 1 · Rev\. A/)).toBeDefined();
  expect(screen.getByText(/SPS-Revision 0 · Rev\. A/)).toBeDefined();
  expect(await screen.findByText(assignment.objectName)).toBeDefined();
  expect(
    screen.getByRole<HTMLButtonElement>("button", { name: "Lieferung vorbereiten" }).disabled,
  ).toBe(true);
  expect(screen.queryByRole("button", { name: "Zur Übergabe freigeben" })).toBeNull();
  expect(screen.getByText(/OP-02/)).toBeDefined();
  expect(
    screen.getByRole("button", { name: "ZIP herunterladen" }).classList.contains("il-btn-primary"),
  ).toBe(true);
});
test("T-33 · Freigabe bestätigt den gelesenen Stand und die vier Dateien ausdrücklich", async () => {
  const { requests } = mount(true);
  const release = await screen.findByRole<HTMLButtonElement>("button", {
    name: "Zur Übergabe freigeben",
  });
  expect(release.disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "GMS vergleichen" })).toBeNull();
  fireEvent.click(screen.getByLabelText(/Lieferung 1 mit 663 Objekten/));
  expect(release.disabled).toBe(false);
  fireEvent.click(release);
  expect(await screen.findByText(/Freigegeben durch Test MTE/)).toBeDefined();
  expect(screen.getByRole("button", { name: "GMS vergleichen" })).toBeDefined();
  expect(requests.filter((line) => line.startsWith("POST"))).toEqual([
    "POST /controllers/c/ede/1/release",
  ]);
  expect(screen.queryByRole("button", { name: "Zur Übergabe freigeben" })).toBeNull();
});

test("FA-824 · Eine neue Lieferung im zweiten Tab ersetzt den geöffneten Prüfstand nicht", async () => {
  const { client, requests } = mount(true);
  const confirm = await screen.findByLabelText<HTMLInputElement>(/Lieferung 1 mit 663 Objekten/);
  fireEvent.click(confirm);
  const key = deliveryKey({ tenantId: "t", controllerId: "c" });
  client.setQueryData<DeliveryOverview>(key, (existing) => {
    const entry = existing?.deliveries[0];
    if (!existing || !entry) {
      throw new Error("Prüfstand fehlt");
    }
    return {
      ...existing,
      deliveries: [{ ...entry, version: 2, count: 664, checksum: "d".repeat(64) }, entry],
    };
  });
  expect(await screen.findByRole("option", { name: /Nr. 2 .*664 Objekte/ })).toBeDefined();
  expect(
    screen.getByRole<HTMLSelectElement>("combobox", { name: "Gespeicherte Lieferung" }).value,
  ).toBe("1");
  expect(screen.getByLabelText<HTMLInputElement>(/Lieferung 1 mit 663 Objekten/).checked).toBe(
    true,
  );
  expect(requests.some((path) => path.endsWith("/2"))).toBe(false);
  expect(requests.some((path) => path.startsWith("POST"))).toBe(false);
});

test("T-33 · Weiter behält den Fokus, solange die nächste Seite noch fehlt", async () => {
  let respond: (() => void) | undefined;
  const loading = new Promise<void>((resolve) => {
    respond = resolve;
  });
  mount(true, loading);
  await screen.findByText("1–1 von 663");
  const next = await screen.findByRole("button", { name: "Weiter" });
  next.focus();
  fireEvent.click(next);
  try {
    expect(await screen.findByText("Seite 2 wird geladen …")).toBeDefined();
    expect(screen.queryByText("1–1 von 663")).toBeNull();
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Zur Übergabe freigeben" }).disabled,
    ).toBe(true);
  } finally {
    respond?.();
  }
  expect(await screen.findByText("51–51 von 663")).toBeDefined();
  expect(document.activeElement).toBe(next);
});

test("FA-825 · Auch nach der Freigabe hat ein Planer keinen Zugriff auf GMS-Belege", async () => {
  mount(false, undefined, true);
  expect(await screen.findByText(/Freigegeben durch Test MTE/)).toBeDefined();
  expect(screen.queryByRole("button", { name: "GMS vergleichen" })).toBeNull();
});
