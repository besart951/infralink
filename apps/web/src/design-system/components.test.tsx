import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useState } from "react";
import { afterEach, beforeAll, describe, expect, test, vi } from "vite-plus/test";
import { expectAccessible } from "../test/accessibility.ts";
import {
  Breadcrumb,
  Button,
  Chip,
  Dialog,
  DraftStatus,
  Field,
  FieldDeviceRow,
  IconButton,
  InlineInput,
  MetaBar,
  ObjectTable,
  PanelHeader,
  SearchInput,
  TemplateCard,
  Toast,
  Toggle,
  Tree,
  TreeNode,
  TypeBadge,
  TypeRail,
} from "./index.ts";

afterEach(cleanup);

test("FA-554: Entwurfsgrenze, Anzahl und Rücknahme bleiben zusammen erkennbar", async () => {
  const { container, rerender } = render(<DraftStatus fields={1000} saving={false} />);
  const status = screen.getByRole("status");
  expect(status.textContent).toMatch(/1['’]000 Felder ungespeichert/);
  expect(status.textContent).toContain("nur in diesem Tab");
  await expectAccessible(container);
  rerender(<DraftStatus fields={0} saving={false} />);
  expect(status.textContent).toContain("Keine offenen Änderungen");
});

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

/** Referenzprojekt 228 1111 00, Feldgerät R03Vtl14 (Pflichtenheft Kapitel 8). */
const rows = [
  {
    type: "BO",
    address: "01",
    name: "B015_228_2111_AAA_R03Vtl14_BO01",
    description: "Freigabe",
    hw: { DO: 1, DI: 1 },
  },
  {
    type: "MI",
    address: "01",
    name: "B015_228_2111_AAA_R03Vtl14_MI01",
    description: "Betriebswahl",
    hw: { DI: 3 },
  },
  {
    type: "AV",
    address: "01",
    name: "B015_228_2111_AAA_R03Vtl14_AV01",
    description: "Sollwert",
    role: "U",
    optional: true,
    active: false,
  },
] as const;

function View() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Alle 4 bearbeiten</Button>
      {open ? (
        <Dialog open title="Objekte bearbeiten">
          <Button onClick={() => setOpen(false)}>Abbrechen</Button>
        </Dialog>
      ) : null}
    </>
  );
}

describe("Design System: Grundkomponenten (#31)", () => {
  test("alle Komponenten zusammen ohne Verstösse gegen WCAG 2.1 AA (#36)", async () => {
    const { container } = render(
      <main>
        <h1>Galerie</h1>
        <Button variant="primary" icon="plus">
          Feldgerät erstellen
        </Button>
        <IconButton icon="trash" label="Feldgerät löschen" danger />
        <SearchInput placeholder="Suchen" />
        <Field label="Raum-Nr." hint="Format 1-146" />
        <InlineInput aria-label="Bezeichnung" dirty defaultValue="Ventil" />
        <Toggle label="Optionales Objekt 01" defaultChecked />
        <Chip active>AI</Chip>
        <TypeBadge type="NC" />
        <TypeRail counts={{ AI: 4, BO: 2, NC: 1 }} active="AI" />
        <MetaBar
          items={[
            { label: "IP", value: "10.1.2.3" },
            { label: "Status", value: "Entwurf", tone: "accent" },
          ]}
        />
        <Breadcrumb
          items={[
            { label: "228", kind: "code" },
            { label: "AAA", kind: "sps" },
            { label: "2111", kind: "current" },
          ]}
        />
        <PanelHeader label="Anlagen-Explorer" />
        <Tree label="Anlagen">
          <TreeNode kind="building" code="228" name="Busgate Süd" open />
          <TreeNode kind="system" code="2111" name="Lüftung" selected />
        </Tree>
        <FieldDeviceRow code="R03Vtl14" name="Ventil" objectCount={3} defaultOpen>
          <ObjectTable rows={rows} />
        </FieldDeviceRow>
        <TemplateCard
          category="Pumpe"
          pattern="AaaPueNN"
          title="Pumpe einfach"
          objects={[{ type: "BO", address: "01", text: "Freigabe" }]}
        />
        <Toast tone="ok" onClose={() => {}}>
          Gespeichert
        </Toast>
      </main>,
    );
    await expectAccessible(container);
  });

  test("Field zeigt den Fehler am Feld und verknüpft ihn nur, solange er besteht (Kapitel 7.3)", () => {
    const { rerender } = render(<Field label="Anlage" hint="4 Ziffern" />);
    const input = screen.getByLabelText("Anlage");
    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(input.getAttribute("aria-describedby")?.split(" ")).toHaveLength(1);
    rerender(
      <Field label="Anlage" hint="4 Ziffern" error="PR-08: Anlagecode 1000–9999, z. B. 2111" />,
    );
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/PR-08/).id).toBe(
      input.getAttribute("aria-describedby")?.split(" ")[1],
    );
  });

  test("Toggle ist ein Schalter mit Namen", () => {
    render(<Toggle label="Optionales Objekt 02" />);
    const toggle = screen.getByRole("switch", { name: "Optionales Objekt 02" });
    expect(toggle.hasAttribute("switch")).toBe(true);
  });

  test("ObjectTable zeigt HW-Punkte als Anzahl pro Typ (PR-20)", () => {
    render(<ObjectTable rows={rows} />);
    expect(screen.getByText("DO 1")).toBeDefined();
    expect(screen.getAllByText("DI 1")).toHaveLength(1);
    expect(screen.getByText("DI 3")).toBeDefined();
    expect(screen.getByRole("columnheader", { name: "BACnet Object Name" })).toBeDefined();
  });

  test("FA-551/FA-552: Code, voller Name und Unterzeile gehören auch vor dem Öffnen zusammen", async () => {
    const user = userEvent.setup();
    const prefix = "TEST_228_2111_BAA_Lueftungszentrale_Nord_";
    const toggle = vi.fn();
    render(
      <main>
        <FieldDeviceRow
          code="R03Vtl14"
          name={prefix + "R03Vtl14"}
          subtitle="Raum Nord"
          onToggle={toggle}
        />
        <FieldDeviceRow
          code="R03Vtl15"
          name={prefix + "R03Vtl15"}
          subtitle="Raum Süd"
          onToggle={toggle}
        />
        <FieldDeviceRow code="R03Vtl16" name="Ventil" />
      </main>,
    );
    const first = screen.getByRole("button", {
      name: "R03Vtl14 " + prefix + "R03Vtl14",
      description: "Raum Nord",
      expanded: false,
    });
    const second = screen.getByRole("button", {
      name: "R03Vtl15 " + prefix + "R03Vtl15",
      description: "Raum Süd",
      expanded: false,
    });
    expect(first.getAttribute("aria-describedby")).not.toBe(
      second.getAttribute("aria-describedby"),
    );
    expect(
      screen.getByRole("button", { name: "R03Vtl16 Ventil" }).hasAttribute("aria-describedby"),
    ).toBe(false);
    expect(screen.getAllByText("Ventil")).toHaveLength(1);
    await user.tab();
    expect(document.activeElement).toBe(first);
    await user.hover(screen.getByText(prefix + "R03Vtl15"));
    expect(document.activeElement).toBe(first);
    expect(toggle).not.toHaveBeenCalled();
    await user.click(screen.getByText("Raum Süd"));
    expect(toggle).toHaveBeenCalledExactlyOnceWith(true);
  });

  test("FieldDeviceRow klappt per Tastatur auf", async () => {
    const user = userEvent.setup();
    render(
      <FieldDeviceRow code="R03Vtl14" name="Ventil">
        <p>Objekte</p>
      </FieldDeviceRow>,
    );
    const toggle = screen.getByRole("button", { name: /R03Vtl14/, expanded: false });
    toggle.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByText("Objekte")).toBeDefined();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  test("FA-554: Abbrechen beim Aushängen gibt den Fokus an den Auslöser zurück", async () => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <View />
      </StrictMode>,
    );
    const trigger = screen.getByRole("button", { name: "Alle 4 bearbeiten" });
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Abbrechen" }));
    expect(document.activeElement).toBe(trigger);
  });

  test("FA-554: InlineInput trennt Entwurf, Fehler und Schreibschutz beim Fokuswechsel", async () => {
    const user = userEvent.setup();
    render(
      <main>
        <InlineInput
          aria-label="Zustand"
          dirty
          aria-invalid="true"
          aria-describedby="problem"
          defaultValue="Test"
        />
        <span id="problem">In B2 fehlt dieser Wert.</span>
        <InlineInput aria-label="Vorlage" readOnly value="Vorgabe" />
      </main>,
    );
    const field = screen.getByRole("textbox", {
      name: "Zustand",
      description: "In B2 fehlt dieser Wert.",
    });
    await user.tab();
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("data-dirty")).toBe("true");
    const fixed = screen.getByRole("textbox", { name: "Vorlage" });
    await user.click(fixed);
    await user.keyboard("Test");
    expect(screen.getByDisplayValue("Vorgabe")).toBe(fixed);
    expect(fixed.hasAttribute("data-dirty")).toBe(false);
  });

  test("Dialog nutzt natives <dialog> modal und meldet das Schliessen", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    function Harness() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog
          open={open}
          title="Feldgerät erstellen"
          onClose={() => {
            onClose();
            setOpen(false);
          }}
        >
          <p>Inhalt</p>
        </Dialog>
      );
    }
    const { container } = render(<Harness />);
    const dialog = container.querySelector("dialog");
    expect(dialog?.open).toBe(true);
    expect(dialog?.getAttribute("role")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Feldgerät erstellen" })).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Schliessen" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(dialog?.open).toBe(false);
  });
});

/** Ausschnitt des Explorers: Gebäudegruppe 228 → Schaltschrank 1111 00 → Anlage 2111. */
function Explorer() {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string>();
  return (
    <Tree label="Anlagen">
      <TreeNode
        kind="building"
        code="228"
        name="Busgate Süd"
        open={open}
        onClick={() => setOpen(!open)}
      />
      {open ? (
        <>
          <TreeNode kind="cabinet" code="1111 00" name="Klimazentrale" open />
          <TreeNode
            kind="system"
            code="2111"
            name="Lüftung"
            selected={selected === "2111"}
            onClick={() => setSelected("2111")}
          />
        </>
      ) : null}
    </Tree>
  );
}

const delayedTree = (loaded: boolean) => (
  <Tree label="Anlagen">
    <TreeNode kind="building" name="Gebäudegruppe 228" open />
    {loaded ? <TreeNode kind="sps" code="AAA" name="Klimazentrale" selected /> : null}
  </Tree>
);

describe("Tree: Tastatur nach WAI-ARIA (#36)", () => {
  test("FA-551 · ein nachgeladener Direkteinstieg wird ohne Fokuswechsel zum einzigen Tab-Stopp", () => {
    const { rerender } = render(delayedTree(false));
    const focus = document.activeElement;
    rerender(delayedTree(true));
    expect(screen.getAllByRole("treeitem").map((item) => item.tabIndex)).toEqual([-1, 0]);
    expect(document.activeElement).toBe(focus);
  });
  test("rechts auf einem aufgeklappten Knoten ohne Kinder bleibt der Fokus stehen", async () => {
    const user = userEvent.setup();
    render(
      <Tree label="Anlagen">
        <TreeNode kind="building" code="228" name="Busgate Süd" open />
        <TreeNode kind="building" code="229" name="Dock B" />
      </Tree>,
    );
    await user.tab();
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(screen.getByRole("treeitem", { name: /228/ }));
  });

  test("ein Tab-Stopp, Pfeile bewegen, rechts klappt auf, Enter wählt, links springt zur Ebene darüber", async () => {
    const user = userEvent.setup();
    render(<Explorer />);
    await user.tab();
    const building = screen.getByRole("treeitem", { name: /228/ });
    expect(document.activeElement).toBe(building);
    await user.keyboard("{ArrowRight}");
    expect(building.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    const plant = screen.getByRole("treeitem", { name: /2111/ });
    expect(plant.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(plant);
    await user.keyboard("{ArrowLeft}");
    expect(document.activeElement).toBe(screen.getByRole("treeitem", { name: /1111 00/ }));
    expect(screen.getAllByRole("treeitem").filter((item) => item.tabIndex === 0)).toHaveLength(1);
  });

  test("Leertaste löst erst beim Loslassen aus, wie bei <button> (Modern Web Guidance)", async () => {
    const user = userEvent.setup();
    render(<Explorer />);
    await user.tab();
    const building = screen.getByRole("treeitem", { name: /228/ });
    await user.keyboard("[Space>]");
    expect(building.getAttribute("aria-expanded")).toBe("false");
    await user.keyboard("[/Space]");
    expect(building.getAttribute("aria-expanded")).toBe("true");
  });

  test("mit onToggle klappen Pfeiltasten nur auf, Enter aktiviert (WAI-ARIA Tree View)", async () => {
    const user = userEvent.setup();
    const toggled: Array<string> = [];
    const activated: Array<string> = [];
    render(
      <Tree label="Anlagen">
        <TreeNode
          kind="cabinet"
          code="1111 00"
          name="Klimazentrale"
          onToggle={() => toggled.push("1111")}
          onClick={() => activated.push("1111")}
        />
      </Tree>,
    );
    await user.tab();
    await user.keyboard("{ArrowRight}");
    expect([toggled, activated]).toEqual([["1111"], []]);
    await user.keyboard("{Enter}");
    expect(activated).toEqual(["1111"]);
  });
});

test("FA-551: Der aktive Typfilter bleibt auch bei null Treffern per Tastatur erreichbar", async () => {
  const change = vi.fn();
  const user = userEvent.setup();
  render(<TypeRail counts={{ AI: 5 }} active="AO" onSelect={change} />);
  const current = screen.getByRole("button", { name: /0 AO/, pressed: true });
  current.focus();
  await user.keyboard("{Enter}");
  expect(change).toHaveBeenCalledExactlyOnceWith("AO");
});
