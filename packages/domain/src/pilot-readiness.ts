import { isEvidenceReference } from "./evidence.ts";
import { CHECKS, PILOT_AREAS, PILOT_REQUIREMENTS, samePilotTarget } from "./pilot-types.ts";
import type {
  Assessment,
  GmsProof,
  EvidenceState,
  PilotCheck,
  PilotEvidence,
  PilotStart,
  PilotStatus,
  PilotStep,
  ProofContext,
} from "./pilot-types.ts";

type Attempt = { readonly version: number; readonly action: PilotEvidence };
function attempts(entries: ReadonlyArray<PilotStep>, key: PilotCheck): Array<Attempt> {
  return entries.flatMap(({ version, action }) =>
    action.kind === "evidence" && action.check === key ? [{ version, action }] : [],
  );
}

/** T-12 gilt für AAA dieses Schranks und den letzten Vergleich derselben Belegart je Lieferung. */
export function eligibleProofs(start: PilotStart, comparisons: ReadonlyArray<GmsProof>) {
  const aaa = start.target.controllers.find((controller) => controller.name === "AAA");
  if (!aaa) {
    return [];
  }
  const latest = new Map<string, GmsProof>();
  for (const item of comparisons) {
    if (
      item.controllerId !== aaa.id ||
      item.name !== aaa.name ||
      item.deviceInstance !== aaa.deviceInstance
    ) {
      continue;
    }
    const key = item.deliveryVersion + "/" + item.mode;
    if ((latest.get(key)?.version ?? 0) < item.version) {
      latest.set(key, item);
    }
  }
  return [...latest.values()];
}

export function needsFollowUp(check: PilotCheck, state: EvidenceState) {
  return (
    state === "failed" ||
    state === "open" ||
    (state === "local" && PILOT_REQUIREMENTS[check].external)
  );
}

export function proofMatchesStatus(item: GmsProof, state: EvidenceState) {
  return state === "failed"
    ? !item.ok
    : item.ok &&
        ((state === "external" && item.mode === "integrator") ||
          (state === "local" && item.mode === "local"));
}
function comparisonFits(start: PilotStart, action: PilotEvidence, context: ProofContext) {
  if (action.check !== "gms" || action.state === "open") {
    return action.comparisonId === null;
  }
  if (action.state === "failed" && !action.comparisonId) {
    return true;
  }
  const item = eligibleProofs(start, context.comparisons).find(
    (proof) => proof.id === action.comparisonId,
  );
  return !!item && item.reference === action.reference && proofMatchesStatus(item, action.state);
}

/** NFA-101 bis NFA-106 sowie Kapitel 7.2. Leistungsgrenzen sind strikt, RPO/RTO einschliesslich. */
export function metricBreach(values: NonNullable<PilotEvidence["measurements"]>) {
  if (values.kind === "load") {
    if (values.objects <= 100_000) {
      return { field: "objects", expectation: "mehr als 100’000 Objekte" };
    }
    if (values.controllers < 150) {
      return { field: "controllers", expectation: "mindestens 150 SPS" };
    }
    if (values.listMs >= 1000) {
      return { field: "listMs", expectation: "Listenabfrage unter 1’000 ms" };
    }
    if (values.createMs >= 2000) {
      return { field: "createMs", expectation: "Anlegen unter 2’000 ms" };
    }
    if (values.exportMs >= 30_000) {
      return { field: "exportMs", expectation: "Export unter 30’000 ms" };
    }
    if (values.importMs >= 60_000) {
      return { field: "importMs", expectation: "Import unter 60’000 ms" };
    }
    if (values.liveMs >= 1000) {
      return { field: "liveMs", expectation: "Live-Anzeige unter 1’000 ms" };
    }
  } else {
    if (values.lossSeconds > 86_400) {
      return { field: "lossSeconds", expectation: "höchstens 86’400 s Datenverlust" };
    }
    if (values.serviceSeconds > 28_800) {
      return { field: "serviceSeconds", expectation: "Wiederanlauf in höchstens 28’800 s" };
    }
  }
  return undefined;
}
function timingProblem(action: PilotEvidence) {
  const values = action.measurements;
  if (values && (values.kind !== action.check || action.state === "open")) {
    return "MEASUREMENTS";
  }
  if (action.state === "failed" || action.state === "open") {
    return undefined;
  }
  if ((action.check === "load" || action.check === "recovery") && !values) {
    return "MEASUREMENTS";
  }
  return values && metricBreach(values) ? "LIMIT" : undefined;
}

export function evidenceProblem(
  entries: ReadonlyArray<PilotStep>,
  start: PilotStart,
  action: PilotEvidence,
  context: ProofContext,
) {
  const previous = attempts(entries, action.check).at(-1);
  if (action.follows !== (previous?.version ?? null)) {
    return "FOLLOW_UP";
  }
  if (start.mode === "local" && action.state === "external") {
    return "SIMULATION";
  }
  if (
    action.reference === null ? action.state !== "open" : !isEvidenceReference(action.reference)
  ) {
    return "REFERENCE";
  }
  if (needsFollowUp(action.check, action.state) && !action.next?.trim()) {
    return "NEXT";
  }
  if (!comparisonFits(start, action, context)) {
    return "GMS_PROOF";
  }
  return timingProblem(action);
}

export function gradePilot(
  entries: ReadonlyArray<PilotStep>,
  start: PilotStart | undefined,
  status: PilotStatus,
  context: ProofContext,
) {
  const checks = CHECKS.map((key) => {
    const history = attempts(entries, key);
    const last = history.at(-1);
    const state = last?.action.state ?? "open";
    const stale = !!(start && last && !comparisonFits(start, last.action, context));
    const met =
      !stale && (state === "external" || (state === "local" && !PILOT_REQUIREMENTS[key].external));
    return {
      key,
      state,
      last,
      met,
      stale,
      attempts: history.length,
      failures: history.filter((entry) => entry.action.state === "failed"),
    };
  });
  const targetCurrent =
    !!start && context.targets.some((target) => samePilotTarget(target, start.target));
  const ready =
    !!start &&
    start.mode === "pilot" &&
    status === "running" &&
    targetCurrent &&
    checks.every((row) => row.met);
  const latest = entries.at(-1)?.action;
  const positive = ready && latest?.kind === "assessment" && latest.positive;
  return { checks, ready, positive, targetCurrent };
}

export function assessmentProblem(action: Assessment, ready: boolean) {
  if (!isEvidenceReference(action.reference)) {
    return "REFERENCE";
  }
  if (
    action.areas.length !== PILOT_AREAS.length ||
    !PILOT_AREAS.every((area) => action.areas.some((item) => item.area === area))
  ) {
    return "AREAS";
  }
  if (action.positive && (!ready || action.areas.some((area) => area.vote !== "accepted"))) {
    return "BLOCKED";
  }
  return undefined;
}
