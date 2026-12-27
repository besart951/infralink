import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import {
  ok,
  err,
  examineSource,
  decideDefect,
  newDefect,
  criteriaForRevision,
  canApproveCriteria,
} from "@infralink/domain";
import type { Result, AcceptanceRecord, InspectionFinding } from "@infralink/domain";
import type { TenantTx } from "../db/database.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { inTenantResult, inTenantSnapshot } from "../db/tenant-transactions.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { InspectionAccess } from "../inspections/inspection-access.ts";
import { InspectionsRepository } from "../inspections/inspections.repository.ts";
import { HandoversRepository } from "../handovers/handovers.repository.ts";
import { inspectionSource } from "../inspections/inspections.schemas.ts";
import { AcceptanceRepository } from "./acceptance.repository.ts";
import { acceptanceState, releasesOf, pageOf } from "./acceptance-state.ts";
import type { AcceptanceFilter, AcceptanceInput } from "./acceptance.schemas.ts";
export type AcceptanceError =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "VERSION_CONFLICT"
  | "INVALID_CRITERIA"
  | "INVALID_DECISION"
  | "RETEST"
  | "RESPONSIBLE"
  | "TRACKING"
  | "DOWNGRADE"
  | "INCOMPLETE";
export type PendingAcceptance = {
  state: State;
  criteria: NonNullable<State["summary"]["criteria"]>;
};
type State = ReturnType<typeof acceptanceState> & { author: string; cabinetId: string };

@Injectable()
export class AcceptanceService {
  constructor(
    private readonly db: DatabaseClient,
    private readonly access: InspectionAccess,
    private readonly data: AcceptanceRepository,
    private readonly inspections: InspectionsRepository,
    private readonly handovers: HandoversRepository,
  ) {}

  /** Die Vorschau zeigt wahlweise die geplante Prüfbasis. Die Abnahme prüft immer die freigegebene. */
  private async load(
    tx: TenantTx,
    ctx: TenantContext,
    id: string,
    write: boolean,
    proposed?: string,
  ): Promise<Result<State, AcceptanceError>> {
    const access = await this.access.context(tx, ctx, id, write);
    if (!access.ok) {
      return access;
    }
    const { controller, history, key, author, owner, canPrepare } = access.value;
    const { projectId } = key;
    const sources = history
      .filter((source) => source.projectId !== null)
      .map((source) => inspectionSource.parse(source));
    const allowed = sources.map((s) => s.id);
    const active = new Set(sources.filter((s) => s.projectId === projectId).map((s) => s.id));
    if (proposed && !active.has(proposed)) {
      return err("NOT_FOUND");
    }
    const journal = await this.data.entries(tx, key, allowed);
    const team = await this.data.team(tx, key, write);
    const releases = releasesOf(journal);
    const criteria = criteriaForRevision(controller.status, journal, active);
    const previewId = proposed ?? criteria?.sourceId ?? [...active][0] ?? null;
    const logs = await this.inspections.across(tx, key, allowed);
    const needed = new Set<string>();
    if (criteria) {
      needed.add(criteria.sourceId);
    }
    if (previewId) {
      needed.add(previewId);
    }
    const rounds = [];
    for (const [sourceId, entries] of logs) {
      rounds.push({ sourceId, version: entries.at(-1)?.version ?? 0 });
      if (entries.some((p) => p.outcome !== "passed")) {
        needed.add(sourceId);
      }
    }
    const bases = await this.handovers.bases(tx, key, [...needed]);
    if (bases.length !== needed.size) {
      return err("INCOMPLETE");
    }
    const findings: Array<InspectionFinding> = [];
    const counts = new Map<string, ReturnType<typeof examineSource>["coverage"]>();
    for (const basis of bases) {
      const result = examineSource(basis.id, basis.sheets, logs.get(basis.id) ?? []);
      if (!result.complete) {
        return err("INCOMPLETE");
      }
      for (const finding of result.findings) {
        findings.push(finding);
      }
      counts.set(basis.id, result.coverage);
    }
    const state = acceptanceState({
      controller,
      owner,
      userId: ctx.userId,
      canPrepare,
      projectId,
      sources,
      team,
      journal,
      releases,
      rounds,
      findings,
      criteria,
      coverage: counts.get(criteria?.sourceId ?? "") ?? [],
      previewId,
      preview: counts.get(previewId ?? "") ?? [],
    });
    return ok({ ...state, author, cabinetId: controller.controlCabinetId });
  }

  /** FA-822 · Nur innerhalb der Transaktion des bisherigen Statuswechsels aufrufen. */
  async check(tx: TenantTx, ctx: TenantContext, id: string, token: string | undefined) {
    const current = await this.load(tx, ctx, id, true);
    if (!current.ok) {
      if (current.error === "INCOMPLETE") {
        return err({ code: "ACCEPTANCE_BLOCKED", reason: "Prüfbasis ist unvollständig." } as const);
      }
      return err({ code: "FORBIDDEN" } as const);
    }
    const state = current.value;
    const { summary } = state;
    if (!summary.owner) {
      return err({ code: "FORBIDDEN" } as const);
    }
    if (token !== undefined && token !== summary.token) {
      return err({ code: "VERSION_CONFLICT" } as const);
    }
    if (!summary.required) {
      return ok(null);
    }
    if (summary.blocked || !summary.criteria) {
      return err({
        code: "ACCEPTANCE_BLOCKED",
        reason: summary.blocks[0] ?? "Freigabe der Prüfkriterien fehlt.",
      } as const);
    }
    if (!token) {
      return err({ code: "VERSION_CONFLICT" } as const);
    }
    return ok({ state, criteria: summary.criteria });
  }
  async receipt(
    tx: TenantTx,
    ctx: TenantContext,
    id: string,
    accepted: PendingAcceptance,
    revision: { number: number; name: string },
  ) {
    const { state, criteria } = accepted;
    return this.append(tx, ctx, id, state, criteria.sourceId, {
      kind: "receipt",
      revision: revision.number,
      name: revision.name,
      criteria,
      coverage: state.summary.coverage,
      rounds: state.rounds,
      items: state.lines.map((line) => line.item),
    });
  }

  read(ctx: TenantContext, id: string, filter: AcceptanceFilter) {
    return inTenantSnapshot(this.db.db, ctx.tenantId, async (tx) => {
      const loaded = await this.load(tx, ctx, id, false, filter.sourceId);
      return loaded.ok ? ok(pageOf(loaded.value, filter)) : loaded;
    });
  }
  private async append(
    tx: TenantTx,
    ctx: TenantContext,
    id: string,
    state: State,
    sourceId: string,
    record: AcceptanceRecord,
  ) {
    const projectId = state.bySource.get(sourceId)?.projectId;
    if (!projectId) {
      return err("NOT_FOUND" as const);
    }
    const value = await this.data.append(
      tx,
      { tenantId: ctx.tenantId, controllerId: id, projectId },
      { actorId: ctx.userId, author: state.author, cabinetId: state.cabinetId, sourceId, record },
    );
    return value ? ok(value) : err("VERSION_CONFLICT" as const);
  }
  save(ctx: TenantContext, id: string, input: AcceptanceInput) {
    return inTenantResult<{ version: number }, AcceptanceError>(
      this.db.db,
      ctx.tenantId,
      async (tx) => {
        const loaded = await this.load(
          tx,
          ctx,
          id,
          true,
          "sourceId" in input ? input.sourceId : undefined,
        );
        if (!loaded.ok) {
          return loaded;
        }
        const state = loaded.value;
        const { summary } = state;
        if (!summary.owner && input.action !== "report" && input.action !== "ready") {
          return err("FORBIDDEN");
        }
        if (input.token !== summary.token) {
          return err("VERSION_CONFLICT");
        }
        switch (input.action) {
          case "approve": {
            if (!canApproveCriteria(summary)) {
              return err("FORBIDDEN");
            }
            const { sourceId, reference, kinds, allowMajor } = input;
            if (
              kinds.some(
                (kind) => !summary.preview.some((row) => row.kind === kind && row.total > 0),
              )
            ) {
              return err("INVALID_CRITERIA");
            }
            return this.append(tx, ctx, id, state, sourceId, {
              kind: "criteria",
              previousReceiptVersion: summary.receipts.at(-1)?.version,
              criteria: { sourceId, reference, kinds, allowMajor },
            });
          }
          case "report": {
            if (!summary.canReport) {
              return err("FORBIDDEN");
            }
            const item = newDefect(randomUUID(), input.sourceId, input.title);
            return this.append(tx, ctx, id, state, item.sourceId, {
              kind: "defect",
              item,
              action: "report",
              note: input.note,
            });
          }
          case "ready":
          case "assess":
          case "resolve":
          case "waive": {
            const line = state.lines.find((row) => row.item.id === input.id);
            if (!line) {
              return err("NOT_FOUND");
            }
            const next = decideDefect(line.item, input, line.context);
            if (!next.ok) {
              return next;
            }
            return this.append(tx, ctx, id, state, line.item.sourceId, {
              kind: "defect",
              action: input.action,
              note: input.note,
              item: next.value,
            });
          }
          default:
            return input satisfies never;
        }
      },
    );
  }
}
