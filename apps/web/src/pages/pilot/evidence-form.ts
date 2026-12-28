import {
  EVIDENCE_STATES,
  PILOT_AREAS,
  PILOT_ROLES,
  PRIORITIES,
  PILOT_VOTES,
} from "@infralink/domain";
import type { Assessment, PilotEvidence, GmsProof } from "@infralink/domain";
import type { PilotEdit } from "./pilot-labels.ts";

export type PilotFieldProblem = { readonly field: string; readonly message: string };
export function readEvidence(
  form: FormData,
  edit: Extract<PilotEdit, { kind: "evidence" }>,
  comparisons: ReadonlyArray<GmsProof>,
): PilotEvidence | PilotFieldProblem | undefined {
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const check = edit.check;
  const state = EVIDENCE_STATES.find((option) => option === value("state"));
  const responsible = PILOT_ROLES.find((option) => option === value("responsible"));
  if (!state || !responsible) {
    return undefined;
  }
  let problem: PilotFieldProblem | undefined;
  const metric = (name: string) => {
    const text = value(name);
    const whole = name === "objects" || name === "controllers";
    const valid = /^(?:\d+|\d{1,3}(?:[’']\d{3})+)(?:[,.]\d+)?$/.test(text);
    const number = Number(text.replaceAll("’", "").replaceAll("'", "").replace(",", "."));
    if (
      !valid ||
      !Number.isFinite(number) ||
      (whole && (!Number.isSafeInteger(number) || number < 1))
    ) {
      problem ??= {
        field: name,
        message: whole
          ? "Eine ganze Zahl grösser als 0 eintragen, zum Beispiel 150."
          : "Eine nicht negative Zahl eintragen, zum Beispiel 200 oder 15,2.",
      };
    }
    return number;
  };
  let measurements: PilotEvidence["measurements"] = null;
  if (state === "local" || state === "external" || (state === "failed" && form.has("measured"))) {
    if (check === "load") {
      measurements = {
        kind: "load",
        objects: metric("objects"),
        controllers: metric("controllers"),
        listMs: metric("listMs"),
        createMs: metric("createMs"),
        exportMs: metric("exportMs"),
        importMs: metric("importMs"),
        liveMs: metric("liveMs"),
      };
    } else if (check === "recovery") {
      measurements = {
        kind: "recovery",
        lossSeconds: metric("lossSeconds"),
        serviceSeconds: metric("serviceSeconds"),
      };
    }
  }
  if (problem) {
    return problem;
  }
  const comparison = comparisons.find((entry) => entry.id === value("comparison"));
  return {
    kind: "evidence",
    check,
    state,
    responsible,
    basis: value("basis"),
    reference: comparison?.reference ?? (value("reference") || null),
    result: value("result"),
    next: value("next") || null,
    measurements,
    comparisonId: comparison?.id ?? null,
    follows: edit.previous?.version ?? null,
  };
}

export function readAssessment(form: FormData): Assessment | undefined {
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const responsible = PILOT_ROLES.find((option) => option === value("responsible"));
  if (!responsible) {
    return undefined;
  }
  const areas: Array<Assessment["areas"][number]> = [];
  for (const area of PILOT_AREAS) {
    const participant = PILOT_ROLES.find((option) => option === value(area + ".responsible"));
    const priority = PRIORITIES.find((option) => option === value(area + ".priority"));
    const vote = PILOT_VOTES.find((option) => option === value(area + ".vote"));
    if (!participant || !priority || !vote) {
      return undefined;
    }
    areas.push({
      area,
      vote,
      scope: value(area + ".scope"),
      excel: value(area + ".excel"),
      task: value(area + ".task"),
      responsible: participant,
      priority,
      due: value(area + ".due") || null,
    });
  }
  return {
    kind: "assessment",
    positive: form.has("positive"),
    reference: value("reference"),
    basis: value("basis"),
    reason: value("reason"),
    fallback: value("fallback"),
    responsible,
    areas,
  };
}
