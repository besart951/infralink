import type { ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { catalogVersionQuery } from "../../api/catalog-queries.ts";
import { deviceDetailQuery } from "../../api/device-queries.ts";
import { useListDraft } from "../../drafts/use-list-draft.ts";
import { DeviceList } from "./DeviceList.tsx";
import type { DraftField } from "./device-draft.ts";
import type { DeviceIssue } from "./device-issue.ts";
import { saveIssue } from "./device-issue.ts";
import { deviceKey, objectKey } from "./device-draft.ts";
import { DEVICE, detail, object } from "./device.fixture.ts";

const live = vi.hoisted(() => ({
  send: vi.fn(),
  cancelPendingLock: vi.fn(),
  onMessage: () => () => {},
}));
vi.mock("../../realtime/RealtimeProvider.tsx", () => ({ useLive: () => live }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
});

const input = () => screen.getByRole("textbox", { name: /Text fix .*AO01/ });

function setup(
  issues: ReadonlyMap<string, DeviceIssue> = new Map(),
  summaryVersion = detail.device.version,
  saving = false,
  target?: ComponentProps<typeof DeviceList>["target"],
  roomNumber: string | null = detail.device.roomNumber,
) {
  const db = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const controllerId = detail.device.controllerId;
  const key = deviceDetailQuery("t", controllerId, DEVICE).queryKey;
  db.setQueryData(key, detail);
  db.setQueryData([...catalogVersionQuery("t", detail.device.catalogVersionId ?? "").queryKey], {
    notificationClasses: [{ number: 98 }, { number: 1 }],
    stateTexts: [],
  });
  const resolve = vi.fn();
  function View({
    empty = false,
    locked = false,
    version = summaryVersion,
  }: {
    readonly empty?: boolean;
    readonly locked?: boolean;
    readonly version?: number;
  }) {
    const draft = useListDraft<DraftField>();
    return (
      <DeviceList
        saving={saving}
        tenantId="t"
        controllerId={controllerId}
        devices={
          empty
            ? []
            : [
                {
                  ...detail.device,
                  roomNumber,
                  version,
                  latestTemplateVersion: null,
                  templateLabel: "Ventil",
                  objectCount: 2,
                  deviationCount: 0,
                  hwObjectCount: 1,
                  openPlaceholders: 0,
                  b4: "ok",
                  lockedBy: locked
                    ? { name: "Test", userId: "other", expiresAt: "2030-01-01T00:00:00Z" }
                    : null,
                },
              ]
        }
        userId="u"
        target={target}
        onBack={vi.fn()}
        canEdit={detail.canEdit}
        draft={draft}
        issues={issues}
        actions={{
          onActive: vi.fn(),
          onAddObject: vi.fn(),
          onConflicts: vi.fn(),
          onDiscardDevice: vi.fn(),
          onDelete: vi.fn(),
          onDuplicate: vi.fn(),
          onSpec: vi.fn(),
          onTemplateUpdate: vi.fn(),
          onResolveVersion: resolve,
          onPasteCells: (_, cells) => draft.setMany(cells),
          onEdit: (_, id, row, field, value) => draft.set(id, row, field, value),
        }}
      />
    );
  }
  const { rerender } = render(
    <QueryClientProvider client={db}>
      <View />
    </QueryClientProvider>,
  );
  if (!target) {
    fireEvent.click(screen.getByText("R03Vtl32"));
  }
  return {
    db,
    key,
    resolve,
    filterOut: () =>
      rerender(
        <QueryClientProvider client={db}>
          <View empty />
        </QueryClientProvider>,
      ),
    announceVersion: () =>
      rerender(
        <QueryClientProvider client={db}>
          <View version={summaryVersion + 1} />
        </QueryClientProvider>,
      ),
    lock: () =>
      rerender(
        <QueryClientProvider client={db}>
          <View locked />
        </QueryClientProvider>,
      ),
  };
}

test("PR-16, FA-210, FA-706 #231 – Befund fokussiert die Raumnummer, bei Fremdsperre nur lesen", () => {
  const { lock } = setup(new Map(), detail.device.version, false, {
    deviceId: DEVICE,
    objectName: undefined,
    field: "roomNumber",
  });
  const room = screen.getByRole("textbox", { name: /^Raum-Nr\./ });
  expect(document.activeElement).toBe(room);
  expect(live.send).toHaveBeenCalledWith(expect.objectContaining({ type: "lock" }));
  fireEvent.change(room, { target: { value: "1-148" } });
  expect(screen.getByDisplayValue("1-148")).toBe(room);
  expect(screen.getByRole("textbox", { name: /^Text individuell/ })).toHaveProperty(
    "value",
    "1-146",
  );
  lock();
  expect(screen.queryByRole("textbox", { name: /^Raum-Nr\./ })).toBeNull();
});

test.each([
  { label: "Raum-Nr.", target: { deviceId: DEVICE, objectName: undefined, field: "roomNumber" } },
  { label: "Suchtreffer", target: { deviceId: DEVICE, objectId: object({}).id } },
  {
    label: "Meldeklasse",
    target: { deviceId: DEVICE, objectName: object({}).objectName, field: "notificationClass" },
  },
  { label: "Geräte-BMK", target: { deviceId: DEVICE, objectName: undefined, field: "bmk" } },
  {
    label: "Objektdetails",
    target: { deviceId: DEVICE, objectName: object({}).objectName, field: "remark" },
  },
])(
  "FA-706, FA-707: $label zieht beim verspäteten Detail den Fokus nicht erneut ins Gerät",
  async ({ target }) => {
    const { db, key, announceVersion } = setup(new Map(), detail.device.version, false, target);
    expect(document.activeElement?.closest(".app-device-body")).not.toBeNull();
    const outside = screen.getByRole("button", { name: "Spezifikation R03Vtl32" });
    outside.focus();
    live.send.mockClear();
    announceVersion();
    expect(screen.queryByRole("textbox", { name: /Text fix .*AO01/ })).toBeNull();
    act(() => {
      db.setQueryData(key, {
        ...detail,
        device: { ...detail.device, version: detail.device.version + 1 },
      });
    });
    await screen.findByRole("textbox", { name: /Text fix .*AO01/ });
    expect(document.activeElement).toBe(outside);
    expect(live.send).not.toHaveBeenCalledWith(expect.objectContaining({ type: "lock" }));
  },
);

test("FA-554, #179 – während des PUT weitertippen, direkte Geräteaktionen bleiben gesperrt", () => {
  setup(new Map(), detail.device.version, true);
  expect(input().closest("[inert]")).toBeNull();
  expect(input().closest('[aria-busy="true"]')).not.toBeNull();
  fireEvent.change(input(), { target: { value: "Nächster Stand" } });
  expect(screen.getByDisplayValue("Nächster Stand")).toBeDefined();
  for (const name of [/Spezifikation R03Vtl32/, /R03Vtl32 löschen/, /R03Vtl32 duplizieren/]) {
    expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
  }
});

test("FA-554, FA-708 – nach Speichern der Spezifikation keinen Entwurf mit älterer Cache-Version starten", async () => {
  const { db, key } = setup(new Map(), detail.device.version + 1);
  expect(screen.queryByRole("textbox", { name: /Text fix .*AO01/ })).toBeNull();
  expect(screen.getByText("Objekte werden geladen …")).toBeDefined();
  act(() => {
    db.setQueryData(key, {
      ...detail,
      device: { ...detail.device, version: detail.device.version + 1 },
    });
  });
  expect(await screen.findByRole("textbox", { name: /Text fix .*AO01/ })).toBeDefined();
});

test("FA-508, PR-15 – auch bei teils gefülltem Alarm die ganze Vorlage und die Reihenfolge zeigen", async () => {
  const { db, key } = setup();
  const alarmPattern = "Alarm = High_Limit = ???, Low_Limit = ???";
  act(() => {
    db.setQueryData(key, {
      ...detail,
      canEdit: ["execution-data"],
      device: { ...detail.device, placeholderValues: { AO01: { alarmDefinition: ["30, 5"] } } },
      objects: [object({ alarmDefinition: "Alarm = High_Limit = 30, 5, Low_Limit = ???" })],
      templateValues: { AO01: { alarmPattern } },
      openPlaceholders: [
        {
          address: "AO01",
          field: "alarmDefinition",
          open: 1,
          text: "Alarm = High_Limit = 30, 5, Low_Limit = ???",
        },
      ],
    });
  });
  const input = await screen.findByRole("textbox", { name: /AO01 Alarm/ });
  const hint = document.getElementById(input.getAttribute("aria-describedby") ?? "");
  expect(hint?.textContent).toContain("2 Werte mit Strichpunkt");
  expect(hint?.textContent).toContain("Low_Limit = ???");
  fireEvent.change(input, { target: { value: "30,5; 5" } });
  expect(hint?.textContent).toContain("High_Limit = 30,5, Low_Limit = 5");
  fireEvent.change(input, { target: { value: "; 0" } });
  expect(hint?.textContent).toContain("High_Limit = ???, Low_Limit = 0");
});

test("FA-506, FA-706: Kennzeichen erklären, ohne das Gerät zu sperren", async () => {
  const { db, key } = setup();
  act(() => {
    db.setQueryData(key, {
      ...detail,
      canEdit: [],
      objects: [
        object({
          responsibility: "U",
          overrides: ["notificationClass", "gmsVisible", "alarmDefinition", "stateText"],
          notificationClass: 0,
          alarmDefinition: "Frost",
          gmsVisible: false,
        }),
      ],
      templateValues: { AO01: { notificationClass: 98, gmsVisible: true, alarmDefinition: null } },
    });
  });
  const info = await screen.findByRole("button", { name: /Details .*AO01/ });
  const hint = document.getElementById(info.getAttribute("aria-describedby") ?? "");
  expect(hint?.getAttribute("role")).toBe("tooltip");
  expect(hint?.textContent).toContain("Unternehmer");
  expect(hint?.textContent).toContain("Alarmdefinition");
  expect(hint?.textContent).toContain("Abw.");
  fireEvent.pointerDown(info);
  info.focus();
  fireEvent.keyDown(info, { key: "Enter" });
  fireEvent.click(info);
  const dialog = screen.getByRole("dialog");
  expect(
    Array.from(dialog.querySelectorAll<HTMLTableRowElement>("table > tbody > tr"), (row) =>
      Array.from(row.cells, (cell) => cell.textContent),
    ),
  ).toEqual([
    ["Meldeklasse", "98", "0"],
    ["GMS sichtbar", "Ja", "Nein"],
    ["Alarm/Definition", "Leer", "Frost"],
    ["Zustandstext", "Nicht verfügbar", "Leer"],
  ]);
  expect(live.send).not.toHaveBeenCalled();
});

test("PR-18: Eigenes Objekt ohne fiktiven Vorlagenvergleich", () => {
  setup();
  fireEvent.click(screen.getByRole("button", { name: /Details .*BV05/ }));
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("Eigenes Objekt ohne Vorlage");
  expect(dialog.querySelector("table")).toBeNull();
});

test.each([
  ["Meins behalten", "Eigener Text"],
  ["Neuen übernehmen", "Neuer Text"],
])("T-15: %s übernimmt auch die aktuelle Geräteversion", async (choice, expected) => {
  const { db, key, resolve } = setup();
  fireEvent.change(input(), { target: { value: "Eigener Text" } });
  act(() => {
    db.setQueryData(key, {
      ...detail,
      device: { ...detail.device, version: 5 },
      objects: detail.objects.map((row) =>
        row.type === "AO" ? { ...row, textFix: "Neuer Text" } : row,
      ),
    });
  });
  const action = await screen.findByRole("button", { name: choice });
  expect(resolve).not.toHaveBeenCalled();
  fireEvent.click(action);
  expect(resolve).toHaveBeenCalledWith(DEVICE, 5);
  expect(input().getAttribute("value")).toBe(expected);
});

test("FA-706: Scrollen bleibt sperrfrei, der Feldfokus sperrt das Gerät", () => {
  setup();
  const region = screen.getByRole("region", { name: /Objekte von/ });
  region.focus();
  fireEvent.keyDown(region, { key: "ArrowRight" });
  fireEvent.pointerDown(region);
  fireEvent.pointerDown(screen.getByRole("columnheader", { name: "NC" }));
  expect(live.send).not.toHaveBeenCalled();
  input().focus();
  expect(live.send).toHaveBeenCalledWith({ type: "lock", fieldDeviceId: DEVICE });
});

test("FA-554/PR-14: Meldeklasse, Vorlagenwert und Fehler bleiben in der bearbeiteten Zelle", async () => {
  const { db, key } = setup();
  await act(() =>
    db.setQueryData(key, { ...detail, templateValues: { AO01: { notificationClass: 98 } } }),
  );
  const hint = await screen.findByText("Vorlage: 98");
  const field = screen.getByRole("textbox", { name: /Meldeklasse .*AO01/ });
  const cell = field.closest("td");
  expect(cell?.contains(hint)).toBe(true);
  field.focus();
  fireEvent.change(field, { target: { value: "999" } });
  const error = screen.getByText(/0–255.*PR-14/);
  expect(cell?.contains(error)).toBe(true);
  expect(error.closest('[role="alert"], [aria-live]')).toBeNull();
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(field.getAttribute("data-dirty")).toBe("true");
  const other = screen.getByRole("textbox", { name: /Meldeklasse .*BV05/ });
  fireEvent.change(other, { target: { value: "-1" } });
  expect(other.getAttribute("aria-invalid")).toBe("true");
  expect(other.getAttribute("aria-describedby")).not.toBe(error.id);
  expect(field.getAttribute("aria-describedby")?.split(" ")).toEqual([hint.id, error.id]);
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: "124" } });
  expect(error.isConnected).toBe(false);
  expect(field.getAttribute("aria-invalid")).toBe("false");
  expect(other.getAttribute("aria-invalid")).toBe("true");
  expect(field.getAttribute("aria-describedby")).toBe(hint.id);
  expect(field.getAttribute("data-dirty")).toBe("true");
  expect(document.activeElement).toBe(field);
});

test("FA-554, PR-14 – abweichende NC-Adresse vor dem Speichern am Eingabefeld erklären", async () => {
  const { db, key } = setup();
  await act(() =>
    db.setQueryData(key, {
      ...detail,
      objects: [
        object({
          type: "NC",
          address: 98,
          objectName: detail.device.name + "_NC098",
          notificationClass: 98,
        }),
      ],
    }),
  );
  const field = await screen.findByRole("textbox", { name: /Meldeklasse .*NC098/ });
  field.focus();
  fireEvent.change(field, { target: { value: "97" } });
  expect(field.getAttribute("aria-invalid")).toBe("true");
  const issue = screen.getByText(/98 oder leer.*PR-14/);
  expect(field.getAttribute("aria-describedby")).toContain(issue.id);
  expect(field.dataset["formatError"]).toBe(issue.textContent);
  fireEvent.change(field, { target: { value: "098" } });
  expect(field.getAttribute("aria-invalid")).toBe("false");
  expect(document.activeElement).toBe(field);
});

test("FA-554/PR-14: B2 und B3 markieren nur den jeweils abgelehnten Stand", () => {
  const object = detail.objects[0];
  if (!object) {
    throw new Error("AO01 fehlt");
  }
  const fields = new Map<DraftField, string>([
    ["nc", "124"],
    ["stateText", "Falsch"],
  ]);
  const sent = new Map([[objectKey(DEVICE, object.id), fields]]);
  const issue = saveIssue(
    {
      code: "RULES",
      status: 422,
      message: "Fehlt in B3.",
      findings: [
        {
          rule: "PR-14",
          severity: "blocks-save",
          message: "Fehlt in B3.",
          hint: "Aus B3 wählen.",
          target: { objectName: object.objectName, field: "notificationClass" },
        },
        {
          rule: "PR-14",
          severity: "blocks-save",
          message: "NC-Adresse stimmt nicht überein.",
          hint: "Gleiche Klasse wählen.",
          target: { objectName: object.objectName, field: "notificationClass" },
        },
        {
          rule: "PR-14",
          severity: "blocks-save",
          message: "Fehlt in B2.",
          hint: "Aus B2 wählen.",
          target: { objectName: object.objectName, field: "stateText" },
        },
      ],
    },
    detail,
    sent,
  );
  setup(new Map([[DEVICE, issue]]));
  const nc = screen.getByRole("textbox", { name: /Meldeklasse .*AO01/ });
  const state = screen.getByRole("textbox", { name: /Zustandstext .*AO01/ });
  // Eine verspätete Antwort darf bereits korrigierte Felder nicht wieder als ungültig markieren.
  fireEvent.change(nc, { target: { value: "98" } });
  expect(nc.getAttribute("aria-invalid")).toBe("false");
  fireEvent.change(nc, { target: { value: "124" } });
  fireEvent.change(state, { target: { value: "Falsch" } });
  expect(screen.getByText(/Fehlt in B3.*Aus B3 wählen.*Gleiche Klasse wählen/).id).toBe(
    nc.getAttribute("aria-describedby"),
  );
  expect(screen.getByText(/Fehlt in B2.*Aus B2 wählen/).id).toBe(
    state.getAttribute("aria-describedby"),
  );
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.change(nc, { target: { value: "0124" } });
  expect(nc.getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(nc, { target: { value: "98" } });
  expect(nc.hasAttribute("aria-describedby")).toBe(false);
  expect(nc.getAttribute("data-dirty")).toBe("true");
  expect(state.getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: /Prüfen · AO01/ }));
  expect(document.activeElement).toBe(state);
  fireEvent.change(state, { target: { value: "" } });
  expect(state.hasAttribute("data-dirty")).toBe(false);
  expect(screen.queryByText(/Bitte markierte Eingaben/)).toBeNull();
});

test("PR-03: Text fix oder Text individuell können die Description korrigieren", () => {
  const object = detail.objects[0];
  if (!object) {
    throw new Error("AO01 fehlt");
  }
  const long = "L".repeat(80);
  const issue = saveIssue(
    {
      code: "PR-03",
      status: 422,
      message: "Description zu lang.",
      findings: [
        {
          rule: "PR-03",
          severity: "blocks-save",
          message: "Description zu lang.",
          hint: "Text individuell oder Text fix kürzen.",
          target: { objectName: object.objectName, field: "description" },
        },
      ],
    },
    detail,
    new Map([
      [objectKey(DEVICE, object.id), new Map<DraftField, string>([["textFix", long]])],
      [deviceKey(DEVICE), new Map<DraftField, string>([["textIndividual", long]])],
    ]),
  );
  setup(new Map([[DEVICE, issue]]));
  const deviceText = screen.getByRole("textbox", { name: /^Text individuell/ });
  fireEvent.change(input(), { target: { value: long } });
  fireEvent.change(deviceText, { target: { value: long } });
  expect(input().getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(deviceText, { target: { value: "Kurz" } });
  expect(input().getAttribute("aria-invalid")).toBe("false");
  fireEvent.change(deviceText, { target: { value: long } });
  expect(input().getAttribute("aria-invalid")).toBe("true");
  fireEvent.change(input(), { target: { value: "Kurz" } });
  expect(input().getAttribute("aria-invalid")).toBe("false");
});

const paste = (text: string) =>
  fireEvent.paste(input(), { clipboardData: { getData: () => text } });
test("FA-554 #136: Vorschau, Abbruch und explizite Übernahme als Entwurf", () => {
  setup();
  const source = "Neu\t\t98\r\nAus\t\t1\r\n";
  paste(source);
  expect(input().getAttribute("value")).toBe("Stellsignal");
  fireEvent.click(screen.getByText("Abbrechen"));
  expect(input().getAttribute("value")).toBe("Stellsignal");
  paste(source);
  fireEvent.click(screen.getByText("Übernehmen (4 Änderungen)"));
  expect(input().getAttribute("value")).toBe("Neu");
  expect(screen.getByDisplayValue("Aus").getAttribute("data-dirty")).toBe("true");
  expect(screen.getByDisplayValue("98").getAttribute("data-dirty")).toBe("true");
  expect(screen.queryByText("Abbrechen")).toBeNull();
});
test("FA-554 #136: Ungültige Werte, berechnete Spalten, eigene Entwürfe und Live-Konflikte blockieren", async () => {
  const { db, key } = setup();
  fireEvent.change(input(), { target: { value: "Entwurf" } });
  paste("Neu\t\t999\tFlags");
  expect(screen.getByText("Eigener Entwurf")).toBeTruthy();
  expect(screen.getByText("Nur 0–255 oder leer")).toBeTruthy();
  expect(screen.getByText("Berechnet")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Übernehmen \(/ }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByText("Abbrechen"));
  fireEvent.change(input(), { target: { value: "Stellsignal" } });
  paste("Neu\nAus");
  act(() => {
    db.setQueryData(key, { ...detail, device: { ...detail.device, version: 5 } });
  });
  await screen.findByText(/Objekte haben sich geändert/);
  expect(screen.getByRole("button", { name: /Übernehmen \(/ }).hasAttribute("disabled")).toBe(true);
  expect(input().getAttribute("value")).toBe("Stellsignal");
});

test("FA-554 #136: leere Zelle löscht den bestehenden Wert erst bei Übernahme", () => {
  setup();
  paste("\t");
  expect(screen.getByText("Löschen")).toBeTruthy();
  expect(input().getAttribute("value")).toBe("Stellsignal");
  fireEvent.click(screen.getByText("Übernehmen (1 Änderung)"));
  expect(input().getAttribute("value")).toBe("");
  expect(input().getAttribute("data-dirty")).toBe("true");
});
test("FA-706 #136: Fremdsperre während der Vorschau verhindert Übernahme", () => {
  const { lock } = setup();
  paste("Neu\nAus");
  lock();
  expect(screen.getAllByText("Gesperrt")).toHaveLength(2);
  expect(screen.getByRole("button", { name: /Übernehmen \(/ }).hasAttribute("disabled")).toBe(true);
});
test("FA-554 #136: Keine Teilübernahme bei fehlenden Rechten auf der zweiten Zeile", async () => {
  const { db, key } = setup();
  paste("Neu\nAus");
  act(() => {
    db.setQueryData(key, {
      ...detail,
      canEdit: ["p-object"],
      objects: detail.objects.map((row) =>
        row.type === "BV" ? { ...row, responsibility: "U" as const } : row,
      ),
    });
  });
  await screen.findByText("Keine Berechtigung");
  expect(screen.getByRole("button", { name: /Übernehmen \(/ }).hasAttribute("disabled")).toBe(true);
  expect(input().getAttribute("value")).toBe("Stellsignal");
});

test("PR-16 #241 · Gerätetext ersetzt in der Liste keine offene Nummer", () => {
  setup(undefined, undefined, false, undefined, null);
  expect(screen.getByText(/Raum-Nr. offen/)).toBeTruthy();
});

test("FA-551, FA-552: Die Geräteübersicht trennt ID, System und Variante, Aufklappen erhält die Objektansicht", async () => {
  setup();
  const list = screen.getByRole("table", { name: "Feldgeräte" });
  expect([...list.querySelectorAll(":scope > thead th")].map((th) => th.textContent)).toEqual([
    "Feldgerät (ID)",
    "Zuständigkeit / System",
    "Typ / Variante",
    "Objekte",
  ]);
  expect(screen.getByRole("cell", { name: "P · B015_228_2111_BAA" })).toBeDefined();
  const button = screen.getByRole("button", {
    name: "R03Vtl32 B015_228_2111_BAA_R03Vtl32",
    expanded: true,
  });
  expect(await screen.findByRole("region", { name: /Objekte von/ })).toBeDefined();
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

test("FA-552 · Bei gefilterter Objektliste ohne offenes Gerät bleibt keine leere Gerätekopfzeile stehen", () => {
  const { filterOut } = setup();
  expect(screen.getByRole("table", { name: "Feldgeräte" })).toBeDefined();
  filterOut();
  expect(screen.queryByRole("table", { name: "Feldgeräte" })).toBeNull();
});
