import { describe, expect, test } from "vite-plus/test";
import {
  FZAG_NAMING_SCHEME,
  compareInstances,
  chooseInstances,
  isCurrentInstance,
} from "../src/index.ts";
import type {
  InstanceBook,
  InstanceObject,
  ProgrammedObject,
  InstanceProof,
} from "../src/index.ts";

const name = "B015_228_1111_AAA_R03Tem01_AI01";
const corrected = "B015_228_1111_AAA_R04Tem01_AI01";
const other = "B015_228_1111_AAA_R02Tem03_AI01";
const programmed: ProgrammedObject = { objectName: name, type: "AI", instanceNumber: 27 };
const target: InstanceObject = { id: "o1", objectName: name, type: "AI", instanceNumber: null };
const second: InstanceObject = { ...target, id: "o2", objectName: other };
const book: InstanceBook = {
  controller: "AAA",
  deviceInstance: 1_500_228,
  objects: [target, second],
  proofs: new Map(),
};
const source = { controller: "AAA", deviceInstance: book.deviceInstance, objects: [programmed] };
const bulk = { kind: "bulk" } as const;
const manual = {
  kind: "single",
  position: 1,
  targetName: corrected,
  reason: "Raumkorrektur in B5 nachvollzogen",
} as const;
const binding: InstanceProof = {
  deviceInstance: book.deviceInstance,
  assignment: {
    objectId: "o1",
    targetName: name,
    sourceName: name,
    type: "AI",
    instanceNumber: 27,
    previous: null,
    position: 1,
    reason: null,
  },
};
describe("T-32 · FA-823 · PR-12 · bestätigter Auszug der SPS AAA", () => {
  test("T-32 · bestätigte Nummer vor und nach dem Hinzufügen eines Objekts bleibt gleich", () => {
    const first = {
      ...book,
      objects: [{ ...target, instanceNumber: 27 }],
      proofs: new Map([["o1", binding]]),
    };
    const updated = { ...first, objects: [second, ...first.objects] };
    for (const b of [first, updated]) {
      expect(compareInstances(b, source).rows).toMatchObject([
        { state: "confirmed", previous: 27 },
      ]);
      expect(chooseInstances(b, source, bulk).ok).toBe(false);
    }
  });
  test("Typ und SPS im früheren Namen müssen zum Auszug passen, auch bei anderem Trennzeichen", () => {
    for (const [from, state] of [
      [corrected.replace("_AAA_", "_BAA_"), "foreign"],
      [corrected.replace("AI01", "BI01"), "wrong-type"],
    ] as const) {
      for (const separator of ["_", "-"]) {
        const adapt = (value: string) => value.replaceAll("_", separator);
        const b = {
          ...book,
          scheme: { ...FZAG_NAMING_SCHEME, separator },
          objects: [{ ...target, objectName: adapt(name) }],
        };
        const extract = { ...source, objects: [{ ...programmed, objectName: adapt(from) }] };
        expect(compareInstances(b, extract).rows[0]?.state).toBe(state);
        expect(chooseInstances(b, extract, { ...manual, targetName: adapt(name) }).ok).toBe(false);
      }
    }
    const mstp = name.replace("_AAA_", "_ABA_");
    expect(
      compareInstances(
        { ...book, objects: [{ ...target, objectName: mstp }] },
        { ...source, objects: [{ ...programmed, objectName: mstp }] },
      ).rows[0]?.state,
    ).toBe("exact");
  });
  test("eine neue Position vor R03Tem01 verändert den Treffer nicht", () => {
    const view = compareInstances({ ...book, objects: [second, target] }, source);
    expect(view.rows).toMatchObject([
      { state: "exact", position: 1, targetName: name, previous: null },
    ]);
    expect(view.missing.map((o) => o.objectName)).toEqual([other]);
    expect(chooseInstances(book, source, bulk)).toEqual({ ok: true, value: [binding.assignment] });
    expect(target.instanceNumber).toBeNull();
  });
  test("R03 und R04 sind kein stiller Treffer. Nur das volle Ziel mit Begründung wird akzeptiert", () => {
    const changed = { ...book, objects: [{ ...target, objectName: corrected }, second] };
    expect(compareInstances(changed, source).rows[0]?.state).toBe("unmatched");
    expect(chooseInstances(changed, source, bulk).ok).toBe(false);
    for (const invalid of [
      { targetName: "AI01" },
      { targetName: corrected.toUpperCase() },
      { reason: "   " },
      { position: 2 },
    ]) {
      expect(chooseInstances(changed, source, { ...manual, ...invalid }).ok).toBe(false);
    }
    expect(chooseInstances(changed, source, manual)).toMatchObject({
      ok: true,
      value: [{ sourceName: name, targetName: corrected, reason: manual.reason }],
    });
  });
  test("Leerzeichen und Schreibweise bleiben für den Vergleich erhalten", () => {
    for (const objectName of [name + " ", name.toUpperCase(), name.slice(5)]) {
      const capture = { ...source, objects: [{ ...programmed, objectName }] };
      expect(compareInstances(book, capture).rows[0]?.state).toBe("unmatched");
      expect(chooseInstances(book, capture, bulk).ok).toBe(false);
    }
  });
  test("Dubletten im Auszug sperren alle Beteiligten, ein unabhängiger Treffer bleibt möglich", () => {
    const good = { ...programmed, objectName: other, instanceNumber: 0 };
    for (const extra of [
      programmed,
      { ...programmed, instanceNumber: 45 },
      { ...programmed, objectName: corrected },
      { ...programmed, type: "AV" as const },
    ]) {
      const capture = { ...source, objects: [good, programmed, extra] };
      expect(compareInstances(book, capture).rows.map((row) => row.state)).toEqual([
        "exact",
        "duplicate",
        "duplicate",
      ]);
      expect(chooseInstances(book, capture, bulk)).toMatchObject({
        ok: true,
        value: [{ objectId: "o2", instanceNumber: 0 }],
      });
      expect(chooseInstances(book, capture, { ...manual, position: 2, targetName: name }).ok).toBe(
        false,
      );
    }
  });
  test("Device Instance, Controller und Typ lassen sich durch Einzelbestätigung nicht umgehen", () => {
    for (const capture of [
      { ...source, deviceInstance: 33 },
      { ...source, controller: "BAA" },
      { ...source, objects: [{ ...programmed, type: "BI" as const }] },
    ]) {
      expect(chooseInstances(book, capture, bulk).ok).toBe(false);
      expect(chooseInstances(book, capture, { ...manual, targetName: name }).ok).toBe(false);
    }
  });
  test("bereits vergebene Nummern gehören nur zum jeweiligen Typ und dürfen nie umgehängt werden", () => {
    const taken = { ...book, objects: [target, { ...second, instanceNumber: 27 }] };
    expect(compareInstances(taken, source).rows[0]?.state).toBe("occupied");
    expect(chooseInstances(taken, source, { ...manual, targetName: name }).ok).toBe(false);
    expect(chooseInstances(taken, source, { ...manual, targetName: other }).ok).toBe(false);
    const differentType = {
      ...book,
      objects: [target, { ...second, type: "AV" as const, instanceNumber: 27 }],
    };
    expect(chooseInstances(differentType, source, bulk).ok).toBe(true);
  });
  test("Nummernänderung nur einzeln am eigenen Objekt. Das neue Ziel darf im Auszug keine eigene Zeile haben", () => {
    const current = { ...book, objects: [{ ...target, instanceNumber: 3 }, second] };
    expect(compareInstances(current, source).rows[0]?.state).toBe("changed");
    expect(chooseInstances(current, source, bulk).ok).toBe(false);
    expect(chooseInstances(current, source, { ...manual, targetName: other }).ok).toBe(false);
    expect(chooseInstances(current, source, { ...manual, targetName: name })).toMatchObject({
      ok: true,
      value: [{ previous: 3, instanceNumber: 27 }],
    });
    const archive = {
      ...source,
      objects: [
        { ...programmed, objectName: corrected },
        { ...programmed, instanceNumber: 3 },
      ],
    };
    expect(chooseInstances(current, archive, { ...manual, targetName: name }).ok).toBe(false);
  });
  test("eine blosse Nummer hat noch keinen Nachweis. Ein bestätigter Name ist an ID, Typ, SPS und Instanz gebunden", () => {
    const saved = { ...target, instanceNumber: 27 };
    const confirmed = { ...book, objects: [saved, second], proofs: new Map([["o1", binding]]) };
    expect(isCurrentInstance(saved, book.deviceInstance, undefined)).toBe(false);
    expect(isCurrentInstance(saved, book.deviceInstance, binding)).toBe(true);
    expect(isCurrentInstance(saved, 13, binding)).toBe(false);
    for (const change of [
      { id: "o2" },
      { objectName: corrected },
      { type: "BI" as const },
      { instanceNumber: 3 },
    ]) {
      expect(isCurrentInstance({ ...saved, ...change }, book.deviceInstance, binding)).toBe(false);
    }
    expect(compareInstances(confirmed, source).rows[0]?.state).toBe("confirmed");
    expect(chooseInstances(confirmed, source, bulk).ok).toBe(false);
    expect(compareInstances({ ...confirmed, proofs: new Map() }, source).rows[0]?.state).toBe(
      "exact",
    );
    expect(
      compareInstances(
        { ...confirmed, objects: [{ ...saved, objectName: corrected }] },
        { ...source, objects: [{ ...programmed, objectName: corrected }] },
      ).rows[0]?.state,
    ).toBe("changed");
  });
  test("begründete Zuordnung eines früheren Namens bleibt belegt und belegt das Ziel für weitere Zeilen", () => {
    const current = {
      ...book,
      objects: [{ ...target, objectName: corrected, instanceNumber: 27 }],
      proofs: new Map([
        [
          "o1",
          {
            ...binding,
            assignment: { ...binding.assignment, targetName: corrected, reason: manual.reason },
          },
        ],
      ]),
    };
    const capture = {
      ...source,
      objects: [programmed, { ...programmed, objectName: other, instanceNumber: 11 }],
    };
    expect(compareInstances(current, capture).rows[0]?.state).toBe("confirmed");
    expect(compareInstances(current, capture).missing).toEqual([]);
    expect(chooseInstances(current, capture, { ...manual, position: 2 }).ok).toBe(false);
  });
});
