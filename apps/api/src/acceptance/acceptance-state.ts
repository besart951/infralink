import { createHash } from "node:crypto";
import {
  reconcileDefects,
  defectHold,
  requiredInspections,
  defectActions,
  defectLevels,
  assertNever,
} from "@infralink/domain";
import type {
  ApprovedCriteria,
  InspectionCoverage,
  InspectionFinding,
  ControllerStatus,
  AcceptanceRecord,
} from "@infralink/domain";
import type { AcceptanceFilter } from "./acceptance.schemas.ts";
import type { AcceptanceRepository } from "./acceptance.repository.ts";
import type { HandoverArchive } from "../handovers/handovers.repository.ts";

type Journal = Awaited<ReturnType<AcceptanceRepository["entries"]>>;
type Member = Awaited<ReturnType<AcceptanceRepository["team"]>>[number];
type Source = Omit<HandoverArchive, "sheets">;
type Stamp = Omit<Journal[number], "record" | "sourceId">;
type Decision = Stamp & Extract<AcceptanceRecord, { kind: "defect" }>;
type Approval = Stamp & Extract<AcceptanceRecord, { kind: "criteria" }>;
type Receipt = Stamp & Extract<AcceptanceRecord, { kind: "receipt" }>;

export function releasesOf(log: Journal) {
  return log.flatMap<Approval>(({ record, version, by, author, at }) =>
    record.kind === "criteria" ? [{ ...record, version, by, author, at }] : [],
  );
}
export function criteriaOf(
  releases: Array<Approval>,
  active: Set<string>,
): ApprovedCriteria | null {
  const approved = releases.findLast((r) => active.has(r.criteria.sourceId));
  return approved ? { ...approved.criteria, version: approved.version } : null;
}

type Input = {
  controller: { id: string; version: number; status: ControllerStatus };
  owner: boolean;
  canPrepare: boolean;
  userId: string;
  projectId: string | null;
  sources: Array<Source>;
  team: Array<Member>;
  journal: Journal;
  releases: Array<Approval>;
  rounds: Array<{ sourceId: string; version: number }>;
  findings: Array<InspectionFinding>;
  criteria: ApprovedCriteria | null;
  coverage: Array<InspectionCoverage>;
  previewId: string | null;
  preview: Array<InspectionCoverage>;
};

export function acceptanceState(data: Input) {
  const {
    controller,
    owner,
    canPrepare,
    userId,
    projectId,
    sources,
    team,
    journal,
    releases,
    rounds,
    findings,
    criteria,
    coverage,
    previewId,
    preview,
  } = data;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich" }).format(new Date());
  const bySource = new Map(sources.map((s) => [s.id, s]));
  const byPoint = new Map(findings.map((f) => [f.id, f]));
  const required =
    journal.length > 0 ||
    rounds.length > 0 ||
    sources.some((s) => s.projectId === projectId && s.revisionNumber === null);
  const records: Array<Decision> = [];
  const trails = new Map<string, Array<Decision>>();
  const receipts: Array<Receipt> = [];
  for (const { record, version, author, at, by } of journal) {
    const stamp = { version, author, at, by };
    switch (record.kind) {
      case "defect": {
        const decision = { ...record, ...stamp };
        records.push(decision);
        const trail = trails.get(record.item.id) ?? [];
        trail.push(decision);
        trails.set(record.item.id, trail);
        break;
      }
      case "receipt":
        receipts.push({
          ...stamp,
          ...record,
          items: record.items.filter((item) => bySource.has(item.sourceId)),
          rounds: record.rounds.filter((r) => bySource.has(r.sourceId)),
        });
        break;
      case "criteria":
        break;
      default:
        assertNever(record);
    }
  }
  const defects = reconcileDefects(
    findings,
    records.map((r) => r.item),
  );
  const owners = team.filter((person) => person.owner);
  const lines = defects.map((item) => {
    const active = projectId !== null && bySource.get(item.sourceId)?.projectId === projectId;
    const finding = byPoint.get(item.id) ?? null;
    const context = {
      userId,
      status: controller.status,
      owner,
      active,
      canPrepare,
      criteria: active ? criteria : null,
      team: active ? team : owners,
      finding,
    };
    const hold = defectHold(item, context.criteria, context.team);
    return {
      item,
      context,
      hold,
      archived: !active,
      late: item.stage !== "resolved" && item.due !== null && item.due < today,
      problem: finding?.problem ?? null,
      latest: finding?.latest ?? null,
      actions: defectActions(item, context),
      trail: trails.get(item.id) ?? [],
    };
  });
  const held = lines.filter((line) => line.hold);
  const checks = required ? requiredInspections(criteria, coverage) : [];
  const blocks = [
    ...checks,
    ...held.slice(0, 5).map((line) => line.item.title + " · " + line.hold),
  ];
  const token = createHash("sha256")
    .update(
      JSON.stringify([
        controller.id,
        controller.version,
        projectId,
        userId,
        owner,
        sources.map((s) => s.id),
        rounds,
        journal.at(-1)?.version ?? 0,
        team,
      ]),
    )
    .digest("hex");
  const summary = {
    accepted: controller.status === "accepted",
    token,
    required,
    owner,
    projectId,
    canReport: Boolean(projectId && (owner || canPrepare)),
    sources,
    team: owner ? team : [],
    criteria,
    coverage,
    previewId,
    preview,
    releases,
    receipts,
    blocks,
    blocked: checks.length + held.length,
    open: lines.filter((l) => l.item.stage !== "resolved").length,
    overdue: lines.filter((l) => l.late).length,
  };
  return { summary, lines, rounds, bySource };
}

export function pageOf(state: ReturnType<typeof acceptanceState>, options: AcceptanceFilter) {
  const query = options.q.toLocaleLowerCase("de-CH");
  const visible = state.lines
    .filter(({ item, hold, problem, late }) => {
      if (
        query &&
        ![
          item.title,
          item.responsible?.name,
          item.severity ? defectLevels[item.severity] : null,
          problem?.note,
        ].some((s) => s?.toLocaleLowerCase("de-CH").includes(query))
      ) {
        return false;
      }
      switch (options.filter) {
        case "blocked":
          return hold !== null;
        case "late":
          return late;
        case "open":
          return item.stage !== "resolved";
        case "resolved":
          return item.stage === "resolved";
        case "all":
          return true;
        default:
          return assertNever(options.filter);
      }
    })
    .sort(
      (a, b) =>
        Number(!!b.hold) - Number(!!a.hold) ||
        Number(b.late) - Number(a.late) ||
        a.item.id.localeCompare(b.item.id),
    );
  const items = visible
    .slice(options.offset, options.offset + 30)
    .map(({ item, hold, late, archived, problem, latest, actions, trail }) => ({
      item,
      hold,
      late,
      archived,
      problem,
      latest,
      actions,
      trail,
    }));
  return { ...state.summary, items, total: visible.length };
}
