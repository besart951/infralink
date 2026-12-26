import { expect, test } from "vite-plus/test";
import { markerLayout } from "./annotations.ts";

test("FA-804 · Nachbarantriebe und Randtreffer behalten ihre Fundstelle und getrennte Nummern", () => {
  const anchors = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0.5 },
    { x: 0.505, y: 0.5 },
    { x: 0.51, y: 0.5 },
    { x: 1, y: 1 },
  ];
  for (const size of [320, 900, 2500]) {
    const labels = markerLayout(anchors, size, size * 0.7, 24);
    expect(labels).toHaveLength(5);
    for (const [index, label] of labels.entries()) {
      expect(label.x * size).toBeGreaterThanOrEqual(12);
      expect((1 - label.y) * size * 0.7).toBeGreaterThan(11.99);
      for (const prior of labels.slice(0, index)) {
        expect(
          Math.hypot((label.x - prior.x) * size, (label.y - prior.y) * size * 0.7),
        ).toBeGreaterThanOrEqual(24);
      }
    }
  }
});

test("FA-803 FA-807 · Nummern weichen einer Leitung aus und lassen das eigentliche Symbol stehen", () => {
  const points = [{ x: 0.5, y: 0.5 }];
  const [original] = markerLayout(points, 1000, 700, 24);
  if (!original) {
    throw new Error("Aufruf ohne Markierung");
  }
  const [shifted] = markerLayout(points, 1000, 700, 24, {
    coverage: (_x, y, _width, height) => (Math.abs(y - original.y) < height / 2 ? 0.06 : 0),
  });
  expect(shifted).toBeDefined();
  expect(Math.abs((shifted?.y ?? 0) - original.y) * 700).toBeGreaterThan(12);
  expect(points).toEqual([{ x: 0.5, y: 0.5 }]);
});
