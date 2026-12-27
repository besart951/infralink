import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { Drawer, usePanel } from "./Drawer.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Panel({ id }: { readonly id: string }) {
  const panel = usePanel("(width < 1000px)");
  return (
    <>
      <button
        type="button"
        aria-controls={id}
        ref={panel.trigger}
        aria-expanded={panel.open}
        onClick={panel.toggle}
      >
        {id}
      </button>
      <Drawer element="nav" id={id} label={id} className="panel" {...panel.drawer}>
        <input aria-label={"Suche " + id} />
      </Drawer>
    </>
  );
}
test("FA-551, FA-555: Spalten unabhängig umschalten, Eingabe und Fokus erhalten", async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const user = userEvent.setup();
  render(
    <>
      <Panel id="Explorer" />
      <Panel id="Katalog" />
    </>,
  );
  const button = screen.getByRole("button", { name: "Explorer" });
  const search = screen.getByLabelText("Suche Explorer");
  await user.type(search, "Test");
  await user.click(button);
  expect(screen.queryByRole("navigation", { name: "Explorer" })).toBeNull();
  expect(screen.getByRole("navigation", { name: "Katalog" })).toBeTruthy();
  expect(document.activeElement).toBe(button);
  const catalog = screen.getByRole("button", { name: "Katalog" });
  await user.click(catalog);
  expect(screen.queryAllByRole("navigation")).toHaveLength(0);
  button.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByDisplayValue("Test")).toBe(search);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Explorer einklappen" }));
  await user.keyboard("{Enter}");
  expect(document.activeElement).toBe(button);
  await user.keyboard("{Enter}");
  await user.click(search);
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(search);
  const resize = (matches: boolean) =>
    act(() => {
      media.matches = matches;
      media.dispatchEvent(new Event("change"));
    });
  resize(true);
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  await user.click(button);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Explorer schliessen" }));
  await user.keyboard("{Escape}");
  expect(document.activeElement).toBe(button);
  resize(false);
  expect(catalog.getAttribute("aria-expanded")).toBe("false");
  await user.click(catalog);
  expect(screen.getAllByRole("navigation")).toHaveLength(2);
});
