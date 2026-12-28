import type {
  ControllerAction,
  ControllerStatus,
  DeviationConfirmation,
  Finding,
  ObjectDeviation,
  Result,
  RevisionComparison,
  RevisionSnapshot,
} from "@infralink/domain";
import {
  applyControllerAction,
  b5Csv,
  b5FromJson,
  b5ToJson,
  availableActions,
  blockingFindings,
  compareSnapshots,
  err,
  mayComment,
  mayConfirmDeviations,
  mayConfirmProjectTemplates,
  mayReadHistory,
  objectDeviations,
  ok,
  revisionCsv,
  snapshotObject,
  suggestRevisionName,
} from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { AcceptanceService } from "../acceptance/acceptance.service.ts";
import type { PendingAcceptance } from "../acceptance/acceptance.service.ts";
import { HandoversService } from "../handovers/handovers.service.ts";
import { ProjectTemplateService } from "../project-templates/project-template.service.ts";
import type { ProjectTemplateView } from "../project-templates/project-template.service.ts";
import { DatabaseClient } from "../db/database.client.ts";
import type { TenantTx } from "../db/database.ts";
import { inTenantResult } from "../db/tenant-transactions.ts";
import { FieldDeviceRepository, toBacnetObject } from "../devices/field-device.repository.ts";
import { FieldDeviceService } from "../devices/field-device.service.ts";
import type { ControllerReview, FieldDeviceError } from "../devices/field-device.service.ts";
import { ControllerRepository } from "../structure/controller.repository.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type {
  CommentRow,
  CommentView,
  HistoryEntry,
  RevisionRow,
  RevisionSummary,
} from "./review.repository.ts";
import { HISTORY_LIMIT, ReviewRepository, summaryOf } from "./review.repository.ts";

export type ReviewError =
  | { readonly code: "ACCEPTANCE_BLOCKED"; readonly reason: string }
  | { readonly code: "NOT_FOUND" }
  | { readonly code: "FORBIDDEN" }
  | { readonly code: "INVALID_TRANSITION"; readonly status: ControllerStatus }
  | { readonly code: "VERSION_CONFLICT" }
  /** Blockierende Prüffehler beim Einreichen (FA-702, T-08). */
  | { readonly code: "RULES"; readonly findings: ReadonlyArray<Finding> }
  /** Abweichung gibt es nicht (mehr), z. B. weil das Feld inzwischen der Vorlage entspricht. */
  | { readonly code: "UNKNOWN_DEVIATION" };

const NOT_FOUND = { code: "NOT_FOUND" } as const;
const FORBIDDEN = { code: "FORBIDDEN" } as const;

export type ReviewState = {
  readonly controller: {
    readonly id: string;
    readonly status: ControllerStatus;
    readonly version: number;
  };
  readonly actions: ReadonlyArray<ControllerAction>;
  readonly findings: ReadonlyArray<Finding>;
  readonly deviations: ReadonlyArray<CheckedDeviation>;
  readonly canConfirm: boolean;
  readonly canComment: boolean;
  readonly canReadHistory: boolean;
  readonly revisions: ReadonlyArray<RevisionSummary>;
  readonly openComments: number;
  /** Projektvorlagen der Geräte mit ihren Unterschieden zur Katalogvorlage; einmal zu bestätigen (PR-18). */
  readonly projectTemplates: ReadonlyArray<ProjectTemplateView>;
  readonly canConfirmTemplates: boolean;
};

export type ActionResult = {
  readonly status: ControllerStatus;
  readonly version: number;
  readonly revision: RevisionSummary | undefined;
};

export type Comparison = RevisionComparison & {
  readonly from: RevisionRow;
  readonly to: RevisionRow | undefined;
};

export type History = {
  readonly entries: ReadonlyArray<HistoryEntry>;
  readonly truncated: boolean;
};

export type HistoryTarget =
  | { readonly kind: "controller"; readonly id: string }
  | { readonly kind: "field-device"; readonly id: string }
  | { readonly kind: "object"; readonly id: string };

export type CommentInput = {
  readonly fieldDeviceId: string | undefined;
  readonly bacnetObjectId: string | undefined;
  readonly text: string;
};

function fromDevices(error: FieldDeviceError): ReviewError {
  return error.code === "NOT_FOUND" ? NOT_FOUND : FORBIDDEN;
}

/** Revisionsart bei Freigabe und Abnahme; andere Übergänge halten keinen Stand fest (Pflichtenheft 2.4). */
function revisionKind(action: ControllerAction): "release" | "acceptance" | undefined {
  switch (action) {
    case "release-phase-3":
      return "release";
    case "accept":
      return "acceptance";
    case "submit-phase-3":
    case "reject-phase-3":
    case "start-execution":
    case "submit-phase-5":
    case "reject-phase-5":
    case "reopen-to-draft":
    case "reopen-to-execution":
      return undefined;
    default:
      return action satisfies never;
  }
}

/** Welche Prüfregeln ein Übergang verlangt (FA-702); nur Einreichen wird blockiert. */
function checkOf(action: ControllerAction): "submit-phase-3" | "submit-phase-5" | undefined {
  return action === "submit-phase-3" || action === "submit-phase-5" ? action : undefined;
}

function snapshotOf(review: ControllerReview): RevisionSnapshot {
  return {
    objects: review.objects.map((entry) =>
      snapshotObject(entry.row.id, entry.deviceName, toBacnetObject(entry.row)),
    ),
  };
}

type CheckedDeviation = ObjectDeviation & { readonly objectVersion: number };

function deviationsOf(
  objects: ControllerReview["objects"],
  confirmations: ReadonlyArray<DeviationConfirmation>,
): ReadonlyArray<CheckedDeviation> {
  // PR-18 · Nicht für jedes einzelne Feld die Bestätigungen aller Geräte durchlaufen.
  const byObject = new Map<string, Array<DeviationConfirmation>>();
  for (const confirmation of confirmations) {
    const matches = byObject.get(confirmation.objectId);
    if (matches) {
      matches.push(confirmation);
    } else {
      byObject.set(confirmation.objectId, [confirmation]);
    }
  }
  return objects.flatMap((entry) =>
    objectDeviations(
      entry.row.id,
      entry.deviceName,
      { ...toBacnetObject(entry.row), overrides: entry.row.overrides },
      byObject.get(entry.row.id) ?? [],
    ).map((deviation) => ({ ...deviation, objectVersion: entry.row.version })),
  );
}

/** Prüfen, Freigeben, Abnehmen, Revisionen, Historie und Kommentare (Pflichtenheft 2.4, 4.7, M9). */
@Injectable()
export class ReviewService {
  constructor(
    private readonly database: DatabaseClient,
    private readonly devices: FieldDeviceService,
    private readonly deviceRows: FieldDeviceRepository,
    private readonly controllers: ControllerRepository,
    private readonly reviews: ReviewRepository,
    private readonly handovers: HandoversService,
    private readonly acceptance: AcceptanceService,
    private readonly templates: ProjectTemplateService,
  ) {}

  private run<T>(
    context: TenantContext,
    work: (tx: TenantTx) => Promise<Result<T, ReviewError>>,
  ): Promise<Result<T, ReviewError>> {
    return inTenantResult(this.database.db, context.tenantId, work);
  }

  private actor(context: TenantContext) {
    return { tenantId: context.tenantId, actorId: context.userId };
  }

  /** Stand für die Prüfansicht: Aktionen, Befunde, Abweichungen, Revisionen. */
  async state(
    context: TenantContext,
    controllerId: string,
  ): Promise<Result<ReviewState, ReviewError>> {
    return this.run(context, async (tx) => {
      const review = await this.devices.controllerReview(tx, context, controllerId);
      if (!review.ok) {
        return err(fromDevices(review.error));
      }
      const { controller, role } = review.value;
      const confirmations = await this.reviews.confirmations(
        tx,
        review.value.objects.map((entry) => entry.row.id),
      );
      return ok({
        controller: { id: controller.id, status: controller.status, version: controller.version },
        actions: availableActions(controller.status, role),
        findings: review.value.findings,
        deviations: deviationsOf(review.value.objects, confirmations),
        canConfirm: mayConfirmDeviations(controller.status, role),
        canComment: mayComment(role),
        canReadHistory: mayReadHistory(role),
        revisions: await this.reviews.revisions(tx, controllerId),
        openComments: await this.reviews.openCommentCount(tx, controllerId),
        projectTemplates: await this.templates.viewsFor(
          tx,
          review.value.devices.map((device) => device.row),
        ),
        canConfirmTemplates: mayConfirmProjectTemplates(role),
      });
    });
  }

  /**
   * Statusübergang (FA-701). Einreichen nur ohne blockierende Prüffehler (FA-702); Freigabe und Abnahme halten
   * einen Revisionsstand fest (FA-703). Die Versionsprüfung des Controllers sperrt parallele Übergänge.
   */
  async act(
    context: TenantContext,
    controllerId: string,
    action: ControllerAction,
    expectedVersion: number,
    revisionName: string | undefined,
    acceptanceToken?: string,
  ): Promise<Result<ActionResult, ReviewError>> {
    return this.run(context, async (tx) => {
      // Zuerst Zugriff prüfen, dann sperren und lesen: Änderungen an Feldgeräten warten, bis Status und Revision
      // geschrieben sind. Wer keinen Zugriff hat, sperrt nichts.
      const access = await this.devices.controllerAccess(tx, context, controllerId);
      if (!access.ok) {
        return err(fromDevices(access.error));
      }
      if (applyControllerAction(access.value.controller.status, action, access.value.role).ok) {
        await this.controllers.findLocked(tx, controllerId, context.tenantId, "update");
      }
      const review = await this.devices.controllerReview(tx, context, controllerId);
      if (!review.ok) {
        return err(fromDevices(review.error));
      }
      const { controller, role } = review.value;
      if (controller.version !== expectedVersion) {
        return err({ code: "VERSION_CONFLICT" });
      }
      const next = applyControllerAction(controller.status, action, role);
      if (!next.ok) {
        return next.error.code === "FORBIDDEN"
          ? err(FORBIDDEN)
          : err({ code: "INVALID_TRANSITION", status: controller.status });
      }
      const check = checkOf(action);
      if (check !== undefined) {
        const blocking = blockingFindings(review.value.findings, check);
        if (blocking.length > 0) {
          return err({ code: "RULES", findings: blocking });
        }
      }
      let approved: PendingAcceptance | null = null;
      if (action === "accept") {
        const checkAcceptance = await this.acceptance.check(
          tx,
          context,
          controllerId,
          acceptanceToken,
        );
        if (!checkAcceptance.ok) {
          return checkAcceptance;
        }
        approved = checkAcceptance.value;
      }
      const updated = await this.controllers.setStatus(
        tx,
        this.actor(context),
        controller,
        expectedVersion,
        next.value,
      );
      if (!updated.ok) {
        return err(updated.error.code === "VERSION_CONFLICT" ? updated.error : FORBIDDEN);
      }
      const kind = revisionKind(action);
      let revision: RevisionSummary | undefined;
      if (kind !== undefined) {
        const number = await this.reviews.nextRevisionNumber(tx, controllerId);
        const model = await this.devices.exportModel(tx, context, controllerId);
        if (!model.ok) {
          return err(fromDevices(model.error));
        }
        const created = await this.reviews.createRevision(tx, this.actor(context), {
          controllerId,
          number,
          name: revisionName ?? suggestRevisionName(number, kind),
          status: next.value,
          // Version 2: voller B5-Stand samt Katalogversion, damit der Export der Revision reproduzierbar ist.
          snapshot: {
            ...snapshotOf(review.value),
            schemaVersion: 2,
            b5: model.value.sheets.map(b5ToJson),
            catalogVersionId: model.value.catalogVersionId,
          },
        });
        if (
          !(await this.handovers.freezeRevision(
            tx,
            context,
            { ...review.value, controller: updated.value },
            created,
          ))
        ) {
          return err({ code: "VERSION_CONFLICT" });
        }
        if (approved) {
          const receipt = await this.acceptance.receipt(
            tx,
            context,
            controllerId,
            approved,
            created,
          );
          if (!receipt.ok) {
            return err({ code: "VERSION_CONFLICT" });
          }
        }
        revision = summaryOf(created);
      }
      return ok({ status: updated.value.status, version: updated.value.version, revision });
    });
  }

  /** PR-18, NFA-102 · Erst die Bestätigungen für den aktuellen Wert abgleichen, dann die Seite bilden. */
  async deviationPage(
    context: TenantContext,
    controllerId: string,
    page: { readonly offset: number; readonly limit: number; readonly onlyOpen: boolean },
  ): Promise<
    Result<
      {
        readonly rows: ReadonlyArray<CheckedDeviation>;
        readonly counts: { readonly total: number; readonly open: number };
      },
      ReviewError
    >
  > {
    return this.run(context, async (tx) => {
      const access = await this.devices.controllerAccess(tx, context, controllerId);
      if (!access.ok) {
        return err(fromDevices(access.error));
      }
      const { controller, deviceNames } = access.value;
      const rows = await this.deviceRows.deviatingObjects(tx, controller);
      const confirmations = await this.reviews.confirmations(
        tx,
        rows.map((row) => row.id),
      );
      const entries = deviationsOf(
        rows.map((row) => ({ row, deviceName: deviceNames.get(row.fieldDeviceId) ?? "" })),
        confirmations,
      );
      const open = entries.filter((entry) => !entry.confirmed);
      const selected = page.onlyOpen ? open : entries;
      return ok({
        counts: { total: entries.length, open: open.length },
        rows: selected.slice(page.offset, page.offset + page.limit),
      });
    });
  }

  /** Abweichungen einzeln bestätigen (PR-18); gilt nur für den aktuell gezeigten Wert. */
  async confirm(
    context: TenantContext,
    controllerId: string,
    items: ReadonlyArray<{
      readonly objectId: string;
      readonly field: string;
      readonly objectVersion: number;
    }>,
  ): Promise<Result<number, ReviewError>> {
    return this.run(context, async (tx) => {
      const access = await this.devices.controllerAccess(tx, context, controllerId);
      if (!access.ok) {
        return err(fromDevices(access.error));
      }
      if (!mayConfirmDeviations(access.value.controller.status, access.value.role)) {
        return err(FORBIDDEN);
      }
      // PR-18 · Wie beim Statuswechsel erst nach der Rechteprüfung sperren. Ein zweiter
      // Prüfer sieht so den ersten Entscheid auch vor dem nächsten Live-Ereignis.
      await this.controllers.findLocked(tx, controllerId, context.tenantId, "update");
      const review = await this.devices.controllerReview(tx, context, controllerId);
      if (!review.ok) {
        return err(fromDevices(review.error));
      }
      if (!mayConfirmDeviations(review.value.controller.status, review.value.role)) {
        return err(FORBIDDEN);
      }
      const selectedIds = new Set(items.map((item) => item.objectId));
      const objects = review.value.objects.filter(({ row }) => selectedIds.has(row.id));
      const previous = await this.reviews.confirmations(
        tx,
        objects.map(({ row }) => row.id),
      );
      const current = new Map(
        deviationsOf(objects, previous).map((entry) => [`${entry.objectId}:${entry.field}`, entry]),
      );
      const confirmations: Array<DeviationConfirmation> = [];
      for (const item of items) {
        const key = `${item.objectId}:${item.field}`;
        const deviation = current.get(key);
        if (deviation === undefined) {
          return err({ code: "UNKNOWN_DEVIATION" });
        }
        if (deviation.confirmed || item.objectVersion !== deviation.objectVersion) {
          return err({ code: "VERSION_CONFLICT" });
        }
        current.delete(key);
        confirmations.push({ objectId: item.objectId, field: item.field, value: deviation.value });
      }
      await this.reviews.confirm(
        tx,
        { tenantId: context.tenantId, actorId: context.userId },
        controllerId,
        confirmations,
      );
      return ok(confirmations.length);
    });
  }

  async revisions(
    context: TenantContext,
    controllerId: string,
  ): Promise<Result<ReadonlyArray<RevisionSummary>, ReviewError>> {
    return this.run(context, async (tx) => {
      const access = await this.devices.controllerAccess(tx, context, controllerId);
      if (!access.ok) {
        return err(fromDevices(access.error));
      }
      return ok(await this.reviews.revisions(tx, controllerId));
    });
  }

  private async revisionOf(
    tx: TenantTx,
    context: TenantContext,
    revisionId: string,
  ): Promise<Result<RevisionRow, ReviewError>> {
    const revision = await this.reviews.revision(tx, revisionId);
    if (revision === undefined) {
      return err(NOT_FOUND);
    }
    const access = await this.devices.controllerAccess(tx, context, revision.controllerId);
    return access.ok ? ok(revision) : err(fromDevices(access.error));
  }

  /** Revision gegen Revision oder gegen den aktuellen Stand (FA-703). */
  async compare(
    context: TenantContext,
    fromId: string,
    toId: string | undefined,
  ): Promise<Result<Comparison, ReviewError>> {
    return this.run<Comparison>(context, async (tx) => {
      const from = await this.revisionOf(tx, context, fromId);
      if (!from.ok) {
        return from;
      }
      if (toId === undefined) {
        const review = await this.devices.controllerReview(tx, context, from.value.controllerId);
        if (!review.ok) {
          return err(fromDevices(review.error));
        }
        return ok({
          ...compareSnapshots(from.value.snapshot, snapshotOf(review.value)),
          from: from.value,
          to: undefined,
        });
      }
      const to = await this.revisionOf(tx, context, toId);
      if (!to.ok) {
        return to;
      }
      if (to.value.controllerId !== from.value.controllerId) {
        return err(NOT_FOUND);
      }
      return ok({
        ...compareSnapshots(from.value.snapshot, to.value.snapshot),
        from: from.value,
        to: to.value,
      });
    });
  }

  /** CSV einer Revision (Pflichtenheft 6.5); derselbe Stand ergibt dieselbe Datei. */
  async exportCsv(
    context: TenantContext,
    revisionId: string,
  ): Promise<Result<{ readonly name: string; readonly csv: string }, ReviewError>> {
    return this.run(context, async (tx) => {
      const revision = await this.revisionOf(tx, context, revisionId);
      if (!revision.ok) {
        return revision;
      }
      const { snapshot } = revision.value;
      // Ab Snapshot Version 2 wie B5 (Pflichtenheft 6.5), ältere Revisionen mit den Revisionsfeldern.
      const csv =
        snapshot.b5 === undefined ? revisionCsv(snapshot) : b5Csv(snapshot.b5.map(b5FromJson));
      return ok({ name: revision.value.name, csv });
    });
  }

  /** Änderungshistorie aus dem Audit-Log (FA-704). */
  async history(
    context: TenantContext,
    target: HistoryTarget,
  ): Promise<Result<History, ReviewError>> {
    return this.run(context, async (tx) => {
      const entries = await this.historyOf(tx, context, target);
      if (!entries.ok) {
        return entries;
      }
      return ok({
        entries: entries.value,
        truncated: entries.value.length >= HISTORY_LIMIT,
      });
    });
  }

  private async historyOf(
    tx: TenantTx,
    context: TenantContext,
    target: HistoryTarget,
  ): Promise<Result<ReadonlyArray<HistoryEntry>, ReviewError>> {
    switch (target.kind) {
      case "controller": {
        const access = await this.devices.controllerAccess(tx, context, target.id);
        if (!access.ok) {
          return err(NOT_FOUND);
        }
        if (!mayReadHistory(access.value.role)) {
          return err(FORBIDDEN);
        }
        return ok(await this.reviews.controllerHistory(tx, target.id));
      }
      case "field-device": {
        const device = await this.deviceRows.find(tx, target.id);
        if (device === undefined) {
          return err(NOT_FOUND);
        }
        const access = await this.devices.controllerAccess(tx, context, device.controllerId);
        if (!access.ok) {
          return err(NOT_FOUND);
        }
        if (!mayReadHistory(access.value.role)) {
          return err(FORBIDDEN);
        }
        const objects = await this.deviceRows.objects(tx, device.id);
        return ok(
          await this.reviews.deviceHistory(
            tx,
            device.id,
            objects.map((object) => object.id),
          ),
        );
      }
      case "object": {
        const object = await this.deviceRows.findObject(tx, target.id);
        if (object === undefined) {
          return err(NOT_FOUND);
        }
        const access = await this.devices.controllerAccess(tx, context, object.controllerId);
        if (!access.ok) {
          return err(NOT_FOUND);
        }
        if (!mayReadHistory(access.value.role)) {
          return err(FORBIDDEN);
        }
        return ok(await this.reviews.objectHistory(tx, object.id));
      }
      default:
        return target satisfies never;
    }
  }

  async comments(
    context: TenantContext,
    controllerId: string,
  ): Promise<Result<ReadonlyArray<CommentView>, ReviewError>> {
    return this.run(context, async (tx) => {
      const access = await this.devices.controllerAccess(tx, context, controllerId);
      if (!access.ok) {
        return err(fromDevices(access.error));
      }
      return ok(await this.reviews.comments(tx, controllerId));
    });
  }

  /** Kommentar an Controller, Feldgerät oder Objekt (FA-705). */
  async addComment(
    context: TenantContext,
    controllerId: string,
    input: CommentInput,
  ): Promise<Result<CommentRow, ReviewError>> {
    return this.run(context, async (tx) => {
      const access = await this.devices.controllerAccess(tx, context, controllerId);
      if (!access.ok) {
        return err(fromDevices(access.error));
      }
      if (!mayComment(access.value.role)) {
        return err(FORBIDDEN);
      }
      let fieldDeviceId = input.fieldDeviceId ?? null;
      let targetName = "";
      if (input.bacnetObjectId !== undefined) {
        const object = await this.deviceRows.findObject(tx, input.bacnetObjectId);
        if (
          object === undefined ||
          object.controllerId !== controllerId ||
          (fieldDeviceId !== null && object.fieldDeviceId !== fieldDeviceId)
        ) {
          return err(NOT_FOUND);
        }
        fieldDeviceId = object.fieldDeviceId;
        targetName = object.objectName;
      } else if (fieldDeviceId !== null) {
        const name = access.value.deviceNames.get(fieldDeviceId);
        if (name === undefined) {
          return err(NOT_FOUND);
        }
        targetName = name;
      }
      return ok(
        await this.reviews.addComment(
          tx,
          { tenantId: context.tenantId, actorId: context.userId },
          {
            controllerId,
            fieldDeviceId,
            bacnetObjectId: input.bacnetObjectId ?? null,
            targetName,
            text: input.text,
          },
        ),
      );
    });
  }

  async setCommentStatus(
    context: TenantContext,
    commentId: string,
    status: "open" | "done",
    expectedVersion: number,
  ): Promise<Result<CommentRow, ReviewError>> {
    return this.run(context, async (tx) => {
      const comment = await this.reviews.comment(tx, commentId);
      if (comment === undefined) {
        return err(NOT_FOUND);
      }
      const access = await this.devices.controllerAccess(tx, context, comment.controllerId);
      if (!access.ok) {
        return err(fromDevices(access.error));
      }
      if (!mayComment(access.value.role)) {
        return err(FORBIDDEN);
      }
      if (comment.version !== expectedVersion) {
        return err({ code: "VERSION_CONFLICT" });
      }
      const updated = await this.reviews.setCommentStatus(
        tx,
        { tenantId: context.tenantId, actorId: context.userId },
        comment,
        expectedVersion,
        status,
      );
      return updated === undefined ? err({ code: "VERSION_CONFLICT" }) : ok(updated);
    });
  }
}
