import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeAll, expect, test, vi } from "vite-plus/test";
import { UnsavedChangesGuard } from "./UnsavedChangesGuard.tsx";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function () {
    this.removeAttribute("open");
  };
});

test("FA-552, FA-554: Filter erhalten Entwurf, anderer Controller verlangt Bestätigung", async () => {
  const user = userEvent.setup();
  const discard = vi.fn();
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: "/m/$tenant/anlagen/$controller",
    component: () => (
      <>
        <span>Liste</span>
        <UnsavedChangesGuard allowSamePathNavigation dirty onDiscard={discard} />
      </>
    ),
  });
  const projects = createRoute({ getParentRoute: () => root, path: "/m/$tenant/projekte" });
  const path = "/m/test/anlagen/BAA";
  window.history.replaceState(null, "", path + "?q=R03Vtl14");
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  const history = createBrowserHistory();
  const router = createRouter({ history, routeTree: root.addChildren([route, projects]) });
  try {
    render(<RouterProvider router={router} />);
    await screen.findByText("Liste");
    history.replace(path + "?q=Vtl&typ=AV");
    await waitFor(() => expect(history.location.search).toBe("?q=Vtl&typ=AV"));
    expect(discard).not.toHaveBeenCalled();
    history.push("/m/test/anlagen/AAA");
    await user.click(await screen.findByRole("button", { name: "Weiter bearbeiten" }));
    expect(history.location.pathname).toBe(path);
    expect(discard).not.toHaveBeenCalled();
    history.push("/m/test/projekte");
    await user.click(await screen.findByRole("button", { name: "Weiter bearbeiten" }));
    expect(history.location.href).toBe(path + "?q=Vtl&typ=AV");
    expect(discard).not.toHaveBeenCalled();
    history.push("/m/anders/anlagen/BAA");
    await user.click(await screen.findByRole("button", { name: "Änderungen verwerfen" }));
    await waitFor(() => expect(history.location.pathname).toBe("/m/anders/anlagen/BAA"));
    expect(discard).toHaveBeenCalledTimes(1);
  } finally {
    cleanup();
    history.destroy();
    scroll.mockRestore();
    window.history.replaceState(null, "", "/");
  }
});

test("FA-554: Alle Entwürfe erst nach Bestätigung verwerfen, sicheren Fokus setzen", async () => {
  const user = userEvent.setup();
  const discard = vi.fn();
  function Controller() {
    const [requested, setRequested] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setRequested(true)}>
          Verwerfen
        </button>
        <UnsavedChangesGuard
          dirty
          onDiscard={discard}
          controllerDraft={{
            devices: 2,
            fields: 3,
            saving: false,
            discardRequested: requested,
            onDismiss: () => setRequested(false),
          }}
        />
      </>
    );
  }
  const root = createRootRoute({ component: Controller });
  const history = createBrowserHistory();
  const router = createRouter({ history, routeTree: root });
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  try {
    render(<RouterProvider router={router} />);
    const trigger = await screen.findByRole("button", { name: "Verwerfen" });
    await user.click(trigger);
    const safe = await screen.findByRole("button", { name: "Weiter bearbeiten" });
    expect(document.activeElement).toBe(safe);
    expect(screen.getByRole("dialog").textContent).toContain("3 geänderte Felder an 2 Feldgeräten");
    await user.click(safe);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(trigger);
    expect(discard).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Alle Änderungen verwerfen" }));
    expect(discard).toHaveBeenCalledOnce();
  } finally {
    cleanup();
    history.destroy();
    scroll.mockRestore();
  }
});
