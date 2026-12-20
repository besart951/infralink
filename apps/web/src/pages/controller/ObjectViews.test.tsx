import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { ObjectViews } from "./ObjectViews.tsx";
import { readViews, viewKey } from "./object-views.ts";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});
const key = viewKey("t", "user", "BAA");
const button = (name: string) => screen.getByRole("button", { name });
const setup = () => {
  const user = userEvent.setup();
  const apply = vi.fn();
  render(
    <ObjectViews
      storageKey={key}
      search={{ typ: "AO", q: "R03Vtl32" }}
      columns={undefined}
      onApply={apply}
    />,
  );
  return { user, apply };
};
test("FA-552 #138: Spalten anordnen, speichern, wiederherstellen und löschen", async () => {
  const { user, apply } = setup();
  await user.click(button("Ansichten verwalten"));
  expect(
    screen.getByRole("checkbox", { name: "BACnet Object Name" }).hasAttribute("disabled"),
  ).toBe(true);
  await user.click(screen.getByRole("checkbox", { name: "Description" }));
  await user.click(button("Nach oben · Adr."));
  await user.type(screen.getByRole("textbox", { name: "Name der Ansicht" }), "Prüfung");
  await user.click(button("Speichern und anwenden"));
  const saved = {
    columns: ["Adr.", "Typ", "BACnet Object Name", "Zustandstext", "NC", "Flags", "Aktiv"],
    search: { typ: "AO", q: "R03Vtl32" },
  };
  expect(apply).toHaveBeenCalledWith(saved);
  expect(readViews(key)).toEqual([{ name: "Prüfung", ...saved }]);
  expect(readViews(viewKey("t", "other", "BAA"))).toEqual([]);
  expect(readViews(viewKey("other", "user", "BAA"))).toEqual([]);
  expect(readViews(viewKey("t", "user", "AAA"))).toEqual([]);
  await user.click(button("Ansichten verwalten"));
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Gespeicherte Ansichten" }),
    "Prüfung",
  );
  await user.click(button("Anwenden"));
  expect(apply).toHaveBeenCalledTimes(2);
  expect(apply).toHaveBeenLastCalledWith(saved);
  await user.click(button("Ansichten verwalten"));
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Gespeicherte Ansichten" }),
    "Prüfung",
  );
  await user.click(button("Löschen"));
  await user.click(button("Löschen bestätigen"));
  expect(readViews(key)).toEqual([]);
  await user.click(button("Standard wiederherstellen"));
  expect(apply).toHaveBeenLastCalledWith(undefined);
});
test("FA-552 #138: manipulierte Ansichten liefern keine fremden Rechte oder ungültige Filter", () => {
  localStorage.setItem(key, "{");
  expect(readViews(key)).toEqual([]);
  const columns = ["BACnet Object Name"];
  localStorage.setItem(
    key,
    JSON.stringify([
      { name: "Falsch", columns: ["NC"], search: {} },
      { name: "Doppelt", columns: [...columns, ...columns], search: {} },
      { name: "Typ", columns, search: { typ: "XX" } },
      { name: "Rechte", columns, search: { tenantId: "other", canEdit: ["p-object"] } },
      { name: "Erlaubt", columns, search: { errors: true }, canEdit: ["p-object"] },
    ]),
  );
  expect(readViews(key)).toEqual([{ name: "Erlaubt", columns, search: { errors: true } }]);
});

test("FA-552 #138: Fremde Änderung in zweitem Tab nicht überschreiben", async () => {
  const { user, apply } = setup();
  await user.click(button("Ansichten verwalten"));
  const other = { name: "Andere Ansicht", columns: ["BACnet Object Name"], search: { typ: "AO" } };
  localStorage.setItem(key, JSON.stringify([other]));
  await user.type(screen.getByRole("textbox", { name: "Name der Ansicht" }), "Test");
  await user.click(button("Speichern und anwenden"));
  expect(screen.getByRole("alert").textContent).toContain("anderen Tab");
  expect(readViews(key)).toEqual([other]);
  expect(apply).not.toHaveBeenCalled();
});
test("FA-552 #138: Speicherfehler anzeigen, ohne Datenverlust abbrechen", async () => {
  const { user, apply } = setup();
  await user.click(button("Ansichten verwalten"));
  await user.type(screen.getByRole("textbox", { name: "Name der Ansicht" }), "Prüfung");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  await user.click(button("Speichern und anwenden"));
  expect(screen.getByRole("alert").textContent).toContain("nicht gespeichert");
  await user.click(button("Abbrechen"));
  expect(apply).not.toHaveBeenCalled();
});
