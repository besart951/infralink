import { expect, test } from "vite-plus/test";
import { mergeWiring } from "./merge-wiring.ts";
const a = {
  id: "a",
  code: "1",
  kind: "DO",
  reserve: false,
  target: null,
  terminal: "X1",
  connection: "Kontakt",
} as const;
const b = { ...a, id: "b", code: "2", terminal: "X2" };
const unit = { id: "u", slot: "02", label: "Karte", channels: [a, b] };
test("FA-708 T-23 · unabhängige Werte zusammenführen, Pro-Feld-Wahl bei Gleichzeitigkeit", () => {
  const mine = {
    ...unit,
    label: "Lokal",
    channels: [a, { ...b, terminal: "X7", connection: "lokal" }],
  };
  const remote = {
    ...unit,
    slot: "03",
    channels: [a, { ...b, terminal: "X8", connection: "extern" }],
  };
  const preview = mergeWiring([unit], [mine], [remote]);
  expect(preview.fields).toBe(3);
  expect(preview.conflicts.map((c) => c.title)).toEqual([
    "02 · Kanal 2 · Klemme",
    "02 · Kanal 2 · Anschluss",
  ]);
  const resolved = mergeWiring(
    [unit],
    [mine],
    [remote],
    Object.fromEntries(
      preview.conflicts.map((c) => [c.key, c.title.endsWith("Klemme") ? "theirs" : "mine"]),
    ),
  );
  expect(resolved.pending).toBe(0);
  expect(resolved.modules).toEqual([
    { ...mine, slot: "03", channels: [a, { ...b, terminal: "X8", connection: "lokal" }] },
  ]);
});
test("FA-554 · Kanal entfernen verschiebt keine Zuordnung, Zurücksetzen entfernt Markierung", () => {
  const removed = { ...unit, channels: [b] };
  const other = { ...unit, channels: [a, { ...b, connection: "neu" }] };
  const result = mergeWiring([unit], [removed], [other]);
  expect(result.conflicts).toEqual([]);
  expect(result.fields).toBe(1);
  expect(result.modules[0]?.channels).toEqual([{ ...b, connection: "neu" }]);
  expect(mergeWiring([unit], structuredClone([unit]), [unit]).fields).toBe(0);
  expect(mergeWiring([unit], [], [other]).pending).toBe(1);
  expect(mergeWiring([unit], [other], [removed]).pending).toBe(0);
});
