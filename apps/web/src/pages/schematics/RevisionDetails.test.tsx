import { test, expect, vi } from "vite-plus/test";
import { render, fireEvent, screen } from "@testing-library/react";
import { FieldResolution } from "./RevisionDetails.tsx";
test("FA-811 · Konflikt setzt keine Auswahl voraus und nimmt einen eigenen Mengenwert entgegen", () => {
  const set = vi.fn();
  const field = {
    key: "room:1:supply",
    label: "Büro · Zuluft",
    conflict: true,
    custom: "number" as const,
    original: "300",
    prior: "320",
    revision: "350",
  };
  const view = render(<FieldResolution field={field} choice={undefined} choose={set} />);
  const select = screen.getByLabelText("Entscheid für Büro · Zuluft");
  expect(select).toHaveProperty("value", "");
  fireEvent.change(select, { target: { value: "custom" } });
  expect(set).toHaveBeenCalledWith({ key: field.key, select: "custom", value: "" });
  view.rerender(
    <FieldResolution
      field={field}
      choice={{ key: field.key, select: "custom", value: "" }}
      choose={set}
    />,
  );
  fireEvent.change(screen.getByLabelText("Eigener Wert für Büro · Zuluft"), {
    target: { value: "335" },
  });
  expect(set).toHaveBeenLastCalledWith({ key: field.key, select: "custom", value: "335" });
  view.unmount();
});
