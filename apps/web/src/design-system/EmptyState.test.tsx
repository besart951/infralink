import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vite-plus/test";
import { EmptyState } from "./EmptyState.tsx";

afterEach(cleanup);

describe("EmptyState (Design System)", () => {
  test("zeigt Titel und Text mit den Klassen des Design Systems", () => {
    render(
      <EmptyState title="Keine Gebäudegruppen" text="Die Struktur erscheint nach dem Import." />,
    );
    const title = screen.getByText("Keine Gebäudegruppen");
    expect(title.className).toBe("il-empty-title");
    expect(screen.getByText("Die Struktur erscheint nach dem Import.").className).toBe(
      "il-empty-text",
    );
    expect(title.parentElement?.className).toBe("il-empty");
  });

  test("ohne Text nur der Titel", () => {
    const { container } = render(<EmptyState title="Nichts ausgewählt" />);
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  test("Aktion wird angezeigt", () => {
    render(<EmptyState title="Vorlagen" action={<button type="button">Importieren</button>} />);
    expect(screen.getByRole("button", { name: "Importieren" })).toBeDefined();
  });
});
