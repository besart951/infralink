import { INSPECTION_KINDS, inspectionKinds, inspectionPlan } from "./inspections.ts";
import type { InspectionEntry, InspectionKind } from "./inspections.ts";
import type { HandoverSheet } from "./handover.ts";
import { assertNever } from "./values.ts";
import type { ControllerStatus } from "./values.ts";
import { err, ok } from "./result.ts";
import type { Result } from "./result.ts";
export const DEFECT_LEVELS = ["critical", "major", "minor", "notice"] as const;
export const DEFECT_STAGES = ["reported", "open", "ready", "resolved"] as const;
export type DefectLevel = (typeof DEFECT_LEVELS)[number];
export const defectLevels = {
  critical: "Kritisch",
  major: "Wesentlich",
  minor: "Geringfügig",
  notice: "Hinweis",
} as const satisfies Record<DefectLevel, string>;
export const defectStages = {
  reported: "Einzustufen",
  open: "Offen",
  ready: "Zur Nachprüfung",
  resolved: "Erledigt",
} as const satisfies Record<(typeof DEFECT_STAGES)[number], string>;
export type ResponsibleAccount = { id: string; name: string };
export type AcceptanceCriteria = {
  sourceId: string;
  reference: string;
  kinds: Array<InspectionKind>;
  allowMajor: boolean;
};
export type ApprovedCriteria = AcceptanceCriteria & { version: number };
export type DefectStatus = {
  severity: DefectLevel | null;
  stage: (typeof DEFECT_STAGES)[number];
  responsible: ResponsibleAccount | null;
  due: string | null;
  exception: number | null;
};

/** FA-822. Eine Meldung zur Nachprüfung ist noch keine Erledigung. */
export function defectHold(
  defect: DefectStatus,
  criteria: ApprovedCriteria | null,
  team: ReadonlyArray<ResponsibleAccount>,
): string | null {
  if (defect.stage === "resolved") {
    return null;
  }
  if (defect.stage === "reported") {
    return "Einstufung des aktuellen Befunds fehlt.";
  }
  switch (defect.severity) {
    case null:
      return "Einstufung fehlt.";
    case "critical":
      return "Kritischer Mangel offen.";
    case "major":
    case "minor":
      if (defect.severity === "major" && !defect.responsible && !defect.due) {
        return majorHold(defect, criteria);
      }
      if (!team.some((person) => person.id === defect.responsible?.id)) {
        return "Zuständiges Konto fehlt oder hat keinen Zugriff mehr.";
      }
      if (!defect.due) {
        return "Frist fehlt.";
      }
      if (defect.severity === "minor") {
        return null;
      }
      return majorHold(defect, criteria);
    case "notice":
      return null;
    default:
      return assertNever(defect.severity);
  }
}

function majorHold(defect: DefectStatus, criteria: ApprovedCriteria | null) {
  if (!criteria) {
    return "Wesentlicher Mangel offen. Ohne gültigen Einzelentscheid ist die Behebung erforderlich.";
  }
  if (!criteria.allowMajor) {
    return "Behebung erforderlich. Die Kriterien erlauben keine Ausnahme.";
  }
  return defect.exception === criteria.version
    ? null
    : "Begründeter Entscheid der Bauherrschaft fehlt.";
}

export function allowedDefectLevels(current: DefectLevel | null) {
  return DEFECT_LEVELS.filter((_, index) => !current || index <= DEFECT_LEVELS.indexOf(current));
}

export type InspectionCoverage = { kind: InspectionKind; total: number; open: number };
export type InspectionFinding = {
  id: string;
  sourceId: string;
  title: string;
  problem: InspectionEntry;
  latest: InspectionEntry;
};
export type Defect = DefectStatus & {
  id: string;
  sourceId: string;
  title: string;
  failure: number;
};
export function newDefect(id: string, sourceId: string, title: string): Defect {
  return {
    id,
    sourceId,
    title,
    stage: "reported",
    severity: null,
    responsible: null,
    due: null,
    exception: null,
    failure: 0,
  };
}

/** FA-821/822 · Auch grosse ungeprüfte Anschlussfolgen kompakt zählen. Ein späteres Bestehen entfernt keine Meldung. */
export function examineSource(
  sourceId: string,
  sheets: ReadonlyArray<HandoverSheet>,
  entries: ReadonlyArray<InspectionEntry>,
) {
  const plan = inspectionPlan(sheets);
  const { rows } = plan.page(entries, { file: true });
  const coverage: Array<InspectionCoverage> = INSPECTION_KINDS.map((kind) => ({
    kind,
    total: 0,
    open: 0,
  }));
  const counts = new Map(coverage.map((c) => [c.kind, c]));
  const failures = new Map<string, InspectionEntry>();
  for (const entry of entries) {
    if (entry.outcome !== "passed" && (failures.get(entry.key)?.version ?? 0) < entry.version) {
      failures.set(entry.key, entry);
    }
  }
  const findings: Array<InspectionFinding> = [];
  for (const row of rows) {
    const counter = counts.get(row.kind);
    if (counter) {
      counter.total += row.quantity;
      if (!row.latest) {
        counter.open += row.quantity;
      }
    }
    const problem = failures.get(row.key);
    if (row.latest && problem) {
      findings.push({
        id: sourceId + "/" + row.key,
        sourceId,
        title: row.label,
        problem,
        latest: row.latest,
      });
    }
  }
  return { coverage, findings, complete: findings.length === failures.size };
}

/** Die Reihenfolge des Journals ist aufsteigend. Eine erneute Störung behält Einstufung und Zuständigkeit. */
export function reconcileDefects(
  findings: ReadonlyArray<InspectionFinding>,
  journal: ReadonlyArray<Defect>,
): Array<Defect> {
  const defects = new Map(journal.map((item) => [item.id, item]));
  for (const { id, sourceId, title, problem } of findings) {
    const old = defects.get(id) ?? newDefect(id, sourceId, title);
    if (problem.version > old.failure) {
      defects.set(id, {
        ...old,
        stage: "reported",
        exception: null,
        failure: problem.version,
      });
    }
  }
  return [...defects.values()];
}

type Decision = { note: string } & (
  | { action: "assess"; severity: DefectLevel; responsibleId: string | null; due: string | null }
  | { action: "waive" | "resolve" | "ready" }
);
type ReviewContext = {
  owner: boolean;
  active: boolean;
  canPrepare: boolean;
  userId: string;
  status: ControllerStatus;
  criteria: ApprovedCriteria | null;
  team: ReadonlyArray<ResponsibleAccount>;
  finding: InspectionFinding | null;
};
type DecisionError =
  | "FORBIDDEN"
  | "INVALID_DECISION"
  | "RETEST"
  | "RESPONSIBLE"
  | "DOWNGRADE"
  | "TRACKING";
export function defectActions(item: Defect, ctx: ReviewContext) {
  const editable = item.stage !== "resolved";
  const classified = editable && item.stage !== "reported" && item.severity !== null;
  const responsible = isControllerAccepted(ctx.status) && item.responsible?.id === ctx.userId;
  const retested =
    !item.failure ||
    (!ctx.active && ctx.owner) ||
    Boolean(
      ctx.finding?.id === item.id &&
      ctx.finding.latest.outcome === "passed" &&
      ctx.finding.latest.version > item.failure,
    );
  const { criteria } = ctx;
  return {
    assess: editable && ctx.owner,
    ready:
      classified &&
      item.stage !== "ready" &&
      ctx.active &&
      (ctx.owner || ctx.canPrepare || responsible),
    waive:
      classified &&
      ctx.owner &&
      ctx.active &&
      ctx.status === "review-phase-5" &&
      item.severity === "major" &&
      !!criteria?.allowMajor &&
      item.exception !== criteria.version &&
      defectHold({ ...item, exception: criteria.version }, criteria, ctx.team) === null,
    resolve: classified && ctx.owner && retested,
  };
}

export function decideDefect(
  item: Defect,
  decision: Decision,
  ctx: ReviewContext,
): Result<Defect, DecisionError> {
  if (!ctx.owner && decision.action !== "ready") {
    return err("FORBIDDEN");
  }
  if (!decision.note.trim() || item.stage === "resolved") {
    return err("INVALID_DECISION");
  }
  const actions = defectActions(item, ctx);
  switch (decision.action) {
    case "assess": {
      const { severity, due, responsibleId } = decision;
      if (!allowedDefectLevels(item.severity).includes(severity)) {
        return err("DOWNGRADE");
      }
      const selected = ctx.team.find((person) => person.id === responsibleId);
      const responsible = selected ? { id: selected.id, name: selected.name } : null;
      if (responsibleId && !responsible) {
        return err("RESPONSIBLE");
      }
      if (
        isControllerAccepted(ctx.status) &&
        (severity === "minor" ||
          (severity === "major" && (responsible || due || item.responsible || item.due))) &&
        (!responsible || !due)
      ) {
        return err("TRACKING");
      }
      return ok({
        ...item,
        severity,
        due,
        responsible,
        exception: null,
        stage: item.stage === "ready" ? "ready" : "open",
      });
    }
    case "ready":
      return actions.ready ? ok({ ...item, stage: "ready" }) : err("FORBIDDEN");
    case "waive":
      return actions.waive && ctx.criteria
        ? ok({ ...item, exception: ctx.criteria.version })
        : err("INVALID_DECISION");
    case "resolve":
      return actions.resolve ? ok({ ...item, exception: null, stage: "resolved" }) : err("RETEST");
    default:
      return assertNever(decision);
  }
}

export function requiredInspections(
  criteria: ApprovedCriteria | null,
  coverage: ReadonlyArray<InspectionCoverage>,
) {
  if (!criteria?.kinds.length) {
    return ["Freigabe der Prüfkriterien fehlt."];
  }
  return criteria.kinds.flatMap((kind) => {
    const count = coverage.find((c) => c.kind === kind);
    if (!count?.total) {
      return [inspectionKinds[kind] + ": keine Prüfpunkte auf dieser Übergabe."];
    }
    return count.open
      ? [inspectionKinds[kind] + " · " + count.open + " von " + count.total + " ungeprüft."]
      : [];
  });
}

export const DEFECT_ACTIONS = ["report", "assess", "waive", "resolve", "ready"] as const;
export const decisionLabels = {
  report: "Gemeldet",
  assess: "Eingestuft",
  waive: "Einzelentscheid",
  resolve: "Nachprüfung bestätigt",
  ready: "Behebung gemeldet",
} as const satisfies Record<(typeof DEFECT_ACTIONS)[number], string>;
export type AcceptanceRecord =
  | { kind: "criteria"; criteria: AcceptanceCriteria; previousReceiptVersion?: number }
  | { kind: "defect"; item: Defect; action: (typeof DEFECT_ACTIONS)[number]; note: string }
  | {
      kind: "receipt";
      revision: number;
      name: string;
      criteria: ApprovedCriteria;
      coverage: Array<InspectionCoverage>;
      rounds: Array<{ sourceId: string; version: number }>;
      items: Array<Defect>;
    };

/** FA-822 · Abgenommene Stände lassen nur die Nachführung zu. */
export function isControllerAccepted(status: ControllerStatus): boolean {
  switch (status) {
    case "draft":
    case "review-phase-3":
    case "released-phase-3":
    case "execution-phase-5":
    case "review-phase-5":
      return false;
    case "accepted":
      return true;
    default:
      return assertNever(status);
  }
}

/**
 * FA-822 · Das Journal ist nach Version aufsteigend sortiert. Nur die Bauherrschaft
 * sieht alle Nachweise der SPS und kann eine Abnahme auslösen. In einer gefilterten
 * Projektansicht können frühere Nachweise anderer Projekte fehlen.
 */
export function criteriaForRevision(
  status: ControllerStatus,
  journal: ReadonlyArray<{ version: number; record: AcceptanceRecord }>,
  activeSources: ReadonlySet<string>,
): ApprovedCriteria | null {
  const accepted = isControllerAccepted(status);
  let receiptVersion: number | undefined;
  let approved: ApprovedCriteria | null = null;
  for (const { record, version } of journal) {
    switch (record.kind) {
      case "receipt":
        receiptVersion = version;
        approved = accepted && activeSources.has(record.criteria.sourceId) ? record.criteria : null;
        break;
      case "criteria":
        if (!accepted && activeSources.has(record.criteria.sourceId)) {
          // Vor #281 war eine Freigabe noch während der Nachführung möglich.
          approved =
            receiptVersion === undefined || record.previousReceiptVersion === receiptVersion
              ? { ...record.criteria, version }
              : null;
        }
        break;
      case "defect":
        break;
      default:
        assertNever(record);
    }
  }
  return approved;
}
