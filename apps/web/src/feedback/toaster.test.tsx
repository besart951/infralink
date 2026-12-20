import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, test } from "vite-plus/test";
import { Toaster, useNotify } from "./toaster.tsx";

afterEach(cleanup);

function Controls() {
  const notify = useNotify();
  const dismiss = useRef<(() => void) | undefined>(undefined);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          dismiss.current = notify("Fehler am Feld", "bad");
        }}
      >
        Prüfen
      </button>
      <button type="button" onClick={() => notify("Verbindung unterbrochen", "bad")}>
        Fehler
      </button>
      <button type="button" onClick={() => dismiss.current?.()}>
        Korrigieren
      </button>
    </>
  );
}

test("FA-554, PR-14 – überholte Feldmeldung einzeln schliessen, andere Fehler bleiben stehen", () => {
  render(
    <Toaster>
      <Controls />
    </Toaster>,
  );
  const region = screen.getByRole("region", { hidden: true });
  fireEvent.click(screen.getByText("Fehler"));
  fireEvent.click(screen.getByText("Prüfen"));
  expect(region.textContent).toContain("Fehler am Feld");
  fireEvent.click(screen.getByText("Korrigieren"));
  expect(region.textContent).toContain("Verbindung unterbrochen");
  expect(region.textContent).not.toContain("Fehler am Feld");
});
