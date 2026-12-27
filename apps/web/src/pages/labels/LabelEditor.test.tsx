import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vite-plus/test";
import { detail } from "../controller/device.fixture.ts";
import { LabelEditor, newProfile } from "./LabelEditor.tsx";

afterEach(cleanup);
function Example() {
  const [draft, update] = useState(newProfile);
  return (
    <LabelEditor
      definition={draft}
      revise={false}
      project="Büro"
      device={{ ...detail.device, bmk: null, position: 14, roomNumber: "1-146" }}
      update={update}
    />
  );
}
const select = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
test("FA-815 T-22 · Raum-Nr. und Position bleiben beim Umordnen getrennt, fehlende BMK bleibt sichtbar", () => {
  render(<Example />);
  select("Teil 1", "roomNumber");
  fireEvent.click(screen.getByRole("button", { name: "Teil hinzufügen" }));
  select("Teil 2", "position");
  select("Stellen 2", "3");
  select("Trennzeichen 2", "/");
  expect(screen.getByText("1-146/014")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Teil 2 nach oben" }));
  expect(screen.getByText("0141-146")).toBeTruthy();
  select("Teil 2", "bmk");
  expect(screen.queryByText("014")).toBeNull();
  expect(screen.getByText("Beschriftung offen")).toBeTruthy();
  expect(screen.getByText(/Pflichtwert fehlt.*BMK/)).toBeTruthy();
});
