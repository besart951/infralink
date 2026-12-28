import { parseObjectName } from "./naming.ts";
import type { NamingScheme } from "./naming.ts";
import { err, ok } from "./result.ts";
import type { Result } from "./result.ts";
import type { BacnetObjectType } from "./values.ts";

export const INSTANCE_ORIGINS = ["sps", "engineering"] as const;
export type InstanceOrigin = (typeof INSTANCE_ORIGINS)[number];

export type ProgrammedObject = {
  readonly objectName: string;
  readonly type: BacnetObjectType;
  readonly instanceNumber: number;
};

export type InstanceExtract = {
  readonly controller: string;
  readonly deviceInstance: number;
  readonly objects: ReadonlyArray<ProgrammedObject>;
};

export type InstanceObject = {
  readonly id: string;
  readonly objectName: string;
  readonly type: BacnetObjectType;
  readonly instanceNumber: number | null;
};

/** Eine Zeile im unveränderlichen Übernahmeprotokoll. Die Position beginnt bei 1. */
export type InstanceAssignment = {
  readonly position: number;
  readonly objectId: string;
  readonly targetName: string;
  readonly sourceName: string;
  readonly previous: number | null;
  readonly type: BacnetObjectType;
  readonly instanceNumber: number;
  readonly reason: string | null;
};

export type InstanceProof = {
  readonly deviceInstance: number;
  readonly assignment: InstanceAssignment;
};

export type InstanceBook = {
  readonly scheme?: NamingScheme;
  readonly controller: string;
  readonly deviceInstance: number;
  readonly objects: ReadonlyArray<InstanceObject>;
  readonly proofs: ReadonlyMap<string, InstanceProof>;
};

/** FA-823. Ein Beleg gilt nur solange alle beteiligten Identitäten übereinstimmen. */
export function isCurrentInstance(
  object: InstanceObject,
  deviceInstance: number,
  proof: InstanceProof | undefined,
) {
  const a = proof?.assignment;
  return (
    proof?.deviceInstance === deviceInstance &&
    a !== undefined &&
    a.objectId === object.id &&
    a.targetName === object.objectName &&
    a.type === object.type &&
    a.instanceNumber === object.instanceNumber
  );
}

export const INSTANCE_STATES = [
  "exact",
  "confirmed",
  "changed",
  "unmatched",
  "foreign",
  "duplicate",
  "wrong-type",
  "occupied",
] as const;
type InstanceState = (typeof INSTANCE_STATES)[number];
export type InstanceChoice =
  | { readonly kind: "bulk" }
  | {
      readonly kind: "single";
      readonly position: number;
      readonly targetName: string;
      readonly reason: string;
    };
type Match = {
  readonly position: number;
  readonly state: InstanceState;
  readonly sourceName: string;
  readonly type: BacnetObjectType;
  readonly instanceNumber: number;
  readonly targetName: string | null;
  readonly previous: number | null;
};

function slot(row: ProgrammedObject | InstanceObject) {
  return row.type + "/" + row.instanceNumber;
}

function duplicates(rows: ReadonlyArray<ProgrammedObject>, key: (row: ProgrammedObject) => string) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const row of rows) {
    const value = key(row);
    if (seen.has(value)) {
      repeated.add(value);
    }
    seen.add(value);
  }
  return repeated;
}

/** PR-12 und T-32. Kein Trimmen, Zerlegen oder Umschreiben des vollständigen Object Name.
 * Erster Durchlauf für alle Kollisionen, damit die spätere Zeile auch die erste sperrt. */
function matchInstances(book: InstanceBook, source: InstanceExtract) {
  const foreign =
    source.controller !== book.controller || source.deviceInstance !== book.deviceInstance;
  const names = duplicates(source.objects, (o) => o.objectName);
  const occupied = duplicates(source.objects, slot);
  const byName = new Map(book.objects.map((o) => [o.objectName, o]));
  const bySlot = new Map(
    book.objects.filter((o) => o.instanceNumber !== null).map((o) => [slot(o), o]),
  );
  const incoming = new Set(source.objects.map((o) => o.objectName));
  const present = new Set<string>();
  const rows = source.objects.map((object, index): Match => {
    const { objectName: sourceName, type, instanceNumber } = object;
    const exact = byName.get(sourceName);
    const holder = bySlot.get(slot(object));
    function row(state: InstanceState, target?: InstanceObject): Match {
      if (target) {
        present.add(target.id);
      }
      return {
        position: index + 1,
        state,
        sourceName,
        type,
        instanceNumber,
        targetName: target?.objectName ?? null,
        previous: target?.instanceNumber ?? null,
      };
    }
    if (foreign) {
      return row("foreign");
    }
    if (names.has(sourceName) || occupied.has(slot(object))) {
      return row("duplicate", exact);
    }
    // Eine andere Bezeichnung darf niemals einen erkennbaren SPS- oder Typkonflikt überdecken.
    const parsed = parseObjectName(sourceName, book.scheme);
    if (parsed.ok) {
      const { gaDevice, objectType } = parsed.value;
      if (gaDevice !== undefined && gaDevice[0] !== book.controller[0]) {
        return row("foreign", exact);
      }
      if (objectType !== undefined && objectType !== type) {
        return row("wrong-type", exact);
      }
    }
    if (!exact) {
      // Erneuter Vergleich nach der begründeten Einzelbestätigung eines früheren Namens.
      if (holder) {
        if (incoming.has(holder.objectName)) {
          return row("occupied");
        }
        const proof = book.proofs.get(holder.id);
        if (
          proof?.assignment.sourceName === sourceName &&
          isCurrentInstance(holder, book.deviceInstance, proof)
        ) {
          return row("confirmed", holder);
        }
      }
      return row("unmatched");
    }
    if (exact.type !== type) {
      return row("wrong-type", exact);
    }
    if (holder && holder.id !== exact.id) {
      return row("occupied", exact);
    }
    const proof = book.proofs.get(exact.id);
    if (
      exact.instanceNumber === instanceNumber &&
      isCurrentInstance(exact, book.deviceInstance, proof)
    ) {
      return row("confirmed", exact);
    }
    if (proof || (exact.instanceNumber !== null && exact.instanceNumber !== instanceNumber)) {
      return row("changed", exact);
    }
    return row("exact", exact);
  });
  return { rows, byName, missing: book.objects.filter((o) => !present.has(o.id)) };
}

export function compareInstances(book: InstanceBook, source: InstanceExtract) {
  const { rows, missing } = matchInstances(book, source);
  return { rows, missing };
}

/** Ein belegter Platz kann bei einer Umbenennung nur seinem bisherigen Objekt zugeordnet werden. */
export function instanceTargets<T extends Pick<InstanceObject, "type" | "instanceNumber">>(
  row: Pick<ProgrammedObject, "type" | "instanceNumber">,
  missing: ReadonlyArray<T>,
): ReadonlyArray<T> {
  const available = missing.filter((obj) => obj.type === row.type);
  const holder = available.find((obj) => obj.instanceNumber === row.instanceNumber);
  return holder ? [holder] : available;
}

function assignment(row: Match, target: InstanceObject, reason: string | null): InstanceAssignment {
  return {
    position: row.position,
    objectId: target.id,
    sourceName: row.sourceName,
    targetName: target.objectName,
    previous: target.instanceNumber,
    type: target.type,
    instanceNumber: row.instanceNumber,
    reason,
  };
}

/** Nur der Server bestimmt die Sammelmenge. Ein Einzelentscheid nennt das Ziel und den Grund. */
export function chooseInstances(
  book: InstanceBook,
  source: InstanceExtract,
  choice: InstanceChoice,
): Result<ReadonlyArray<InstanceAssignment>, "NO_MATCH" | "INVALID_CHOICE"> {
  const { rows, missing, byName } = matchInstances(book, source);
  if (choice.kind === "bulk") {
    const entries = rows.flatMap((row) => {
      const target =
        row.state === "exact" && row.targetName !== null ? byName.get(row.targetName) : undefined;
      return target ? [assignment(row, target, null)] : [];
    });
    return entries.length ? ok(entries) : err("NO_MATCH");
  }
  const row = rows[choice.position - 1],
    target = byName.get(choice.targetName),
    reason = choice.reason.trim();
  if (!row || !target || !reason || target.type !== row.type) {
    return err("INVALID_CHOICE");
  }
  if (row.state === "changed" && row.targetName === target.objectName) {
    return ok([assignment(row, target, reason)]);
  }
  if (row.state !== "unmatched" || !instanceTargets(row, missing).includes(target)) {
    return err("INVALID_CHOICE");
  }
  return ok([assignment(row, target, reason)]);
}
