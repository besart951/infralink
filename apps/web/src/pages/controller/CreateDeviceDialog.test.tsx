import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { sessionQuery, tenantsQuery } from "../../api/queries.ts";
import { Toaster } from "../../feedback/toaster.tsx";
import { CreateDeviceDialog } from "./CreateDeviceDialog.tsx";

const dates = { createdAt: new Date(), updatedAt: new Date() };
const signedIn = {
  user: { id: "u", name: "Testkonto", email: "test@example.org", emailVerified: true, ...dates },
  session: { id: "s", userId: "u", expiresAt: new Date(), token: "test", ...dates },
};
vi.mock("../../auth/auth-client.ts", () => ({
  authClient: { getSession: async () => ({ data: signedIn, error: null }) },
}));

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

function setup(code = 2111, mstp?: { id: string; gaDevice: string }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(sessionQuery.queryKey, signedIn);
  client.setQueryData(tenantsQuery.queryKey, []);
  const options = {
    catalogVersion: { label: "V1" },
    plants: [{ id: "p", code, name: "Anlage" }],
    systemParts:
      code === 4211
        ? []
        : [
            { code: "R01", name: "Raum" },
            { code: "Z01", name: "Zone" },
          ],
    rooms: [
      { code: "R03", name: "1-146", roomNumber: "1-146" },
      { code: "Z01", name: "Süd", roomNumber: "1-120" },
      { code: "Z02", name: "", roomNumber: "1-121" },
    ],
    apparatus: [{ code: "Vtl", name: "Ventil" }],
    templates: [{ pattern: "AaaVtl01", title: "Ventil", objectCount: 2, optionalCount: 0 }],
    projectTemplates: [],
    position: 32,
  };
  const preview = {
    fieldDeviceName: "B015_228_2111_BAA_R03Vtl32",
    objects: [
      {
        type: "AO",
        objectName: "B015_228_2111_BAA_R03Vtl32_AO01",
        description: "Stellwert",
        notificationClass: 0,
      },
      {
        type: "TL",
        objectName: "B015_228_2111_BAA_R03Vtl32_TL01",
        description: "Trend",
        notificationClass: null,
      },
    ],
    optionals: [],
    openPlaceholders: [],
    b4: "ok",
  };
  const send = vi.fn(async (request: Request) =>
    Response.json(request.url.endsWith("/preview") ? preview : options),
  );
  vi.stubGlobal("fetch", send);
  const close = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <Toaster>
        <CreateDeviceDialog
          tenantId="t"
          controllerId="c"
          mstp={mstp}
          initialPlantId="p"
          onClose={close}
          onCreated={vi.fn()}
          onStateChange={vi.fn()}
          canFillPlaceholders
        />
      </Toaster>
    </QueryClientProvider>,
  );
  return { close, send, client, options };
}

test("FA-209: Vorschau und Anlegen bleiben auf dem MS/TP-Blatt", async () => {
  const { send } = setup(2111, { id: "bus", gaDevice: "BBA" });
  await screen.findByRole("option", { name: "R03 1-146" });
  fireEvent.change(screen.getByLabelText("Anlageteil, Raum oder Zone"), {
    target: { value: "R03" },
  });
  fireEvent.change(await screen.findByLabelText("Apparat"), { target: { value: "Vtl" } });
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Anlegen" }));
  const requests = () =>
    send.mock.calls.map(([request]) => request).filter((request) => request.method === "POST");
  await waitFor(() =>
    expect(requests().filter((request) => request.url.endsWith("/field-devices"))).toHaveLength(1),
  );
  expect(requests().some((request) => request.url.endsWith("/preview"))).toBe(true);
  for (const request of requests()) {
    expect(await request.json()).toMatchObject({ mstpDeviceId: "bus", plantId: "p" });
  }
  const first = send.mock.calls[0]?.[0];
  expect(first && new URL(first.url).searchParams.get("mstpDeviceId")).toBe("bus");
});
test("FA-501: Vorauswahl ist kein Entwurf. Raum und Zone enthalten keine doppelte Nummer", async () => {
  const { close } = setup();
  await screen.findByRole("option", { name: "R03 1-146" });
  expect(screen.getByRole("option", { name: "Z01 Süd 1-120" })).toBeTruthy();
  expect(screen.getByRole("option", { name: "Z02 1-121" })).toBeTruthy();
  expect(screen.getByDisplayValue("2111 Anlage")).toBeTruthy();
  fireEvent.click(screen.getByText("Abbrechen"));
  expect(close).toHaveBeenCalledOnce();
});

test("FA-502, FA-503, T-04: Meldeklasse null, 0 und ungültige Position unterscheiden", async () => {
  const { send } = setup();
  await screen.findByRole("option", { name: "R03 1-146" });
  fireEvent.change(screen.getByLabelText("Anlageteil, Raum oder Zone"), {
    target: { value: "R03" },
  });
  fireEvent.change(await screen.findByLabelText("Apparat"), { target: { value: "Vtl" } });
  const table = within(await screen.findByRole("table"));
  expect(table.getByRole("cell", { name: "0" })).toBeTruthy();
  expect(table.getByRole("cell", { name: "–" })).toBeTruthy();
  const position = screen.getByLabelText("Position");
  const submit = screen.getByRole("button", { name: "Anlegen" });
  expect(submit.hasAttribute("disabled")).toBe(false);
  const requests = send.mock.calls.length;
  for (const value of ["00", "100", "1e1", "1.5"]) {
    fireEvent.change(position, { target: { value } });
    expect(position.getAttribute("aria-invalid")).toBe("true");
    const message = screen.getByText(/Position von 01 bis 99/);
    expect(position.getAttribute("aria-describedby")?.split(" ")).toContain(message.id);
    expect(submit.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("table")).toBeNull();
  }
  expect(send).toHaveBeenCalledTimes(requests);
  fireEvent.change(position, { target: { value: "" } });
  expect(await screen.findByText("B015_228_2111_BAA_R03Vtl32_AO01")).toBeTruthy();
  fireEvent.click(screen.getByText("Abbrechen"));
  expect(screen.getByRole("dialog", { name: "Eingaben verwerfen?" })).toBeTruthy();
});

test("T-06, PR-01: belegte Position fokussieren, nach der Korrektur wieder freigeben", async () => {
  const { send, close } = setup();
  await screen.findByRole("option", { name: "R03 1-146" });
  fireEvent.change(screen.getByLabelText("Anlageteil, Raum oder Zone"), {
    target: { value: "R03" },
  });
  fireEvent.change(await screen.findByLabelText("Apparat"), { target: { value: "Vtl" } });
  await screen.findByRole("table");
  const position = screen.getByLabelText("Position");
  const submit = screen.getByRole("button", { name: "Anlegen" });
  const name = "B015_228_2111_BAA_R03Vtl32";
  const message = `Das Feldgerät «${name}» ist bereits vorhanden.`;
  send.mockResolvedValueOnce(
    Response.json(
      {
        code: "DUPLICATE",
        message,
        findings: [
          {
            rule: "PR-01",
            severity: "blocks-save",
            message,
            hint: "Andere Position wählen.",
            target: { fieldDevice: name, field: "position" },
          },
        ],
      },
      { status: 409 },
    ),
  );
  fireEvent.click(submit);
  const error = await screen.findByText(`PR-01: ${message} Andere Position wählen.`);
  expect(close).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(position);
  expect(position.getAttribute("aria-invalid")).toBe("true");
  expect(position.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  expect(submit.hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("table")).toBeDefined();
  fireEvent.change(position, { target: { value: "33" } });
  expect(error.isConnected).toBe(false);
  expect(position.getAttribute("aria-invalid")).toBe("false");
  await screen.findByRole("table");
  expect(submit.hasAttribute("disabled")).toBe(false);
});

test("T-05, FA-406: Keine Auswahl und kein Antrag ohne Recht bei fehlendem B4-Bereich", async () => {
  setup(4211);
  await screen.findByText(/Für Anlage 4211/);
  expect(screen.queryByLabelText("Anlageteil, Raum oder Zone")).toBeNull();
  expect(screen.queryByRole("button", { name: /beantragen/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Anlegen" }).hasAttribute("disabled")).toBe(true);
});

test("T-05, FA-406 und FA-407 · eigener Antrag bleibt beim Anlegen bis zur Freigabe sichtbar", async () => {
  const { client, send, options } = setup(4211);
  const request = {
    id: "req",
    requestedBy: "u",
    plantCode: 4211,
    systemPart: "Anl",
    apparatus: "Sol",
    status: "open",
  };
  send.mockImplementation(async (r: Request) =>
    Response.json(
      r.url.endsWith("/b4-requests")
        ? [
            {
              ...request,
              id: "urspruenglicher-antrag",
              status: "rejected",
              decidedAt: "2026-05-15T08:14:00.000Z",
              decisionNote: "Beleg ergänzen.",
            },
            {
              ...request,
              decidedAt: request.status === "open" ? null : "2026-05-15T08:45:00.000Z",
            },
            {
              ...request,
              id: "abgelehnt",
              apparatus: "Dru",
              status: "rejected",
              decisionNote: "Bitte Regelung wählen",
            },
            { ...request, id: "fremd", requestedBy: "andere", apparatus: "Ext" },
            { ...request, id: "andere-anlage", plantCode: 2111, apparatus: "Dru" },
          ]
        : options,
    ),
  );
  client.setQueryData(tenantsQuery.queryKey, [
    {
      tenantId: "t",
      tenantName: "Lokaler Test",
      companyId: "co",
      companyType: "planner",
      isAdmin: false,
    },
  ]);
  await screen.findByText(/Für Anlage 4211/);
  await screen.findByText(/Anl \+ Sol · wartet auf B4-Freigabe/);
  expect(screen.queryByText(/Ext · wartet|Dru · wartet/)).toBeNull();
  expect(screen.getByRole("button", { name: "Anlegen" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(/Anl \+ Dru · abgelehnt/)).toBeTruthy();
  expect(screen.getByText(/Bitte Regelung wählen/)).toBeTruthy();
  request.status = "approved";
  options.systemParts.push({ code: "Anl", name: "Anlage" });
  await client.invalidateQueries({ queryKey: ["tenant", "t", "catalog"] });
  await client.invalidateQueries({ queryKey: ["tenant", "t", "structure"] });
  await screen.findByLabelText("Anlageteil, Raum oder Zone");
  expect(screen.queryByText(/wartet auf B4-Freigabe/)).toBeNull();
  const approval = await screen.findByText(/Anl \+ Sol · freigegeben/);
  const rejection = screen.getByText(/Anl \+ Sol · abgelehnt/);
  expect(screen.getByText(/Beleg ergänzen/)).toBeTruthy();
  expect(
    approval.compareDocumentPosition(rejection) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(rejection.parentElement?.textContent).not.toContain("Andere Kombination wählen");
  expect(screen.getByDisplayValue("4211 Anlage")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Anlegen" }).hasAttribute("disabled")).toBe(true);
});
