import { projectVisibility } from "../db/visibility.ts";
import type { CabinetAssignment, ProjectPhase, Result } from "@infralink/domain";
import { err, ok } from "@infralink/domain";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { recordChange } from "../db/change-log.ts";
import type { TenantTx } from "../db/database.ts";
import type { WriteError } from "../db/guarded.ts";
import { guarded } from "../db/guarded.ts";
import type { AuditValues } from "../db/schema/audit-values.ts";
import { projectControlCabinets, projectMembers, projects } from "../db/schema/index.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import type { Actor } from "./actor.ts";

export type ProjectRow = typeof projects.$inferSelect;

export type ProjectValues = {
  readonly name: string;
  readonly phase: ProjectPhase;
  readonly startDate: string;
  readonly endDate: string;
};

function audit(row: ProjectRow): AuditValues {
  return {
    catalogVersionId: row.catalogVersionId,
    name: row.name,
    phase: row.phase,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status,
  };
}

/** Projekte mit Schaltschränken; ein Schaltschrank gehört höchstens zu einem offenen Projekt (FA-301 bis FA-304). */
export class ProjectRepository {
  async list(tx: TenantTx): Promise<ReadonlyArray<ProjectRow>> {
    return tx.select().from(projects).orderBy(asc(projects.status), asc(projects.name));
  }

  async find(tx: TenantTx, id: string, lock = false): Promise<ProjectRow | undefined> {
    const query = tx.select().from(projects).where(eq(projects.id, id));
    const [row] = await (lock ? query.for("share") : query);
    return row;
  }

  async cabinetIds(tx: TenantTx, projectId: string): Promise<ReadonlyArray<string>> {
    const rows = await tx
      .select({ id: projectControlCabinets.controlCabinetId })
      .from(projectControlCabinets)
      .where(eq(projectControlCabinets.projectId, projectId));
    return rows.map((row) => row.id);
  }

  /** Katalogversion des offenen Projekts, das den Schrank enthält; `undefined`: neueste veröffentlichte gilt. */
  async boundCatalogOf(tx: TenantTx, cabinetId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ catalogVersionId: projects.catalogVersionId })
      .from(projectControlCabinets)
      .innerJoin(projects, eq(projects.id, projectControlCabinets.projectId))
      .where(
        and(eq(projectControlCabinets.controlCabinetId, cabinetId), eq(projects.status, "open")),
      )
      .limit(1);
    return row?.catalogVersionId ?? undefined;
  }

  /** Schaltschränke aller Projekte in einer Abfrage, für die Projektliste. */
  async cabinetIdsByProject(tx: TenantTx): Promise<ReadonlyMap<string, ReadonlyArray<string>>> {
    const rows = await tx
      .select({
        projectId: projectControlCabinets.projectId,
        cabinetId: projectControlCabinets.controlCabinetId,
      })
      .from(projectControlCabinets);
    const result = new Map<string, Array<string>>();
    for (const row of rows) {
      result.set(row.projectId, [...(result.get(row.projectId) ?? []), row.cabinetId]);
    }
    return result;
  }

  /** Projektzuweisungen eines Kontos zu den Schaltschränken, für `canViewCabinet` und `canEditStructure`. */
  async assignmentsFor(
    tx: TenantTx,
    { tenantId, userId }: Pick<TenantContext, "tenantId" | "userId">,
    cabinetIds: ReadonlyArray<string>,
  ): Promise<ReadonlyMap<string, ReadonlyArray<CabinetAssignment>>> {
    const result = new Map<string, Array<CabinetAssignment>>();
    if (cabinetIds.length === 0) {
      return result;
    }
    const rows = await tx
      .select({
        cabinetId: projectControlCabinets.controlCabinetId,
        projectStatus: projects.status,
        phase: projects.phase,
        access: projectMembers.access,
      })
      .from(projectControlCabinets)
      .innerJoin(projects, eq(projects.id, projectControlCabinets.projectId))
      .leftJoin(
        projectMembers,
        and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId)),
      )
      .where(
        and(
          eq(projectControlCabinets.tenantId, tenantId),
          inArray(projectControlCabinets.controlCabinetId, [...cabinetIds]),
        ),
      );
    for (const row of rows) {
      const assignment: CabinetAssignment = {
        projectStatus: row.projectStatus,
        phase: row.phase,
        access: row.access ?? undefined,
      };
      result.set(row.cabinetId, [...(result.get(row.cabinetId) ?? []), assignment]);
    }
    return result;
  }

  /** Zuweisung des Kontos zu einem Projekt als `CabinetAssignment`, z. B. für neue Schaltschränke im Projekt. */
  async assignmentsForProject(
    tx: TenantTx,
    userId: string,
    projectId: string,
  ): Promise<ReadonlyArray<CabinetAssignment>> {
    const rows = await tx
      .select({
        projectStatus: projects.status,
        phase: projects.phase,
        access: projectMembers.access,
      })
      .from(projects)
      .leftJoin(
        projectMembers,
        and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId)),
      )
      .where(eq(projects.id, projectId));
    return rows.map((row) => ({
      projectStatus: row.projectStatus,
      phase: row.phase,
      access: row.access ?? undefined,
    }));
  }

  /** Offenes Projekt eines Schaltschranks; es gibt höchstens eines (FA-304). */
  async openProjectOf(tx: TenantTx, cabinetId: string): Promise<string | undefined> {
    const [row] = await tx
      .select({ id: projects.id })
      .from(projectControlCabinets)
      .innerJoin(projects, eq(projects.id, projectControlCabinets.projectId))
      .where(
        and(eq(projectControlCabinets.controlCabinetId, cabinetId), eq(projects.status, "open")),
      )
      .limit(1);
    return row?.id;
  }

  /** Schaltschränke aller Projekte, denen das Konto zugewiesen ist (Sichtbarkeit für Planer und Unternehmer). */
  async cabinetIdsOfMember(tx: TenantTx, userId: string): Promise<ReadonlyArray<string>> {
    const rows = await tx
      .selectDistinct({ id: projectControlCabinets.controlCabinetId })
      .from(projectControlCabinets)
      .innerJoin(
        projectMembers,
        and(
          eq(projectMembers.projectId, projectControlCabinets.projectId),
          eq(projectMembers.userId, userId),
        ),
      );
    return rows.map((row) => row.id);
  }

  /** Projekte, denen das Konto zugewiesen ist. */
  async idsOfMember(tx: TenantTx, userId: string): Promise<ReadonlyArray<string>> {
    return [...(await this.assignmentsOfMember(tx, userId)).keys()];
  }
  async assignmentsOfMember(tx: TenantTx, userId: string) {
    const rows = await tx
      .select({ id: projectMembers.projectId, access: projectMembers.access })
      .from(projectMembers)
      .where(eq(projectMembers.userId, userId));
    return new Map(rows.map((r) => [r.id, r.access]));
  }

  async create(
    tx: TenantTx,
    actor: Actor,
    values: ProjectValues,
  ): Promise<Result<ProjectRow, WriteError>> {
    const inserted = await guarded(tx, (savepoint) =>
      savepoint
        .insert(projects)
        .values({ tenantId: actor.tenantId, ...values })
        .returning(),
    );
    if (!inserted.ok) {
      return inserted;
    }
    const [row] = inserted.value;
    if (row === undefined) {
      return err({ code: "NOT_FOUND" });
    }
    await recordChange(tx, {
      ...actor,
      projectId: row.id,
      visibility: projectVisibility(row.id),
      entity: "project",
      entityId: row.id,
      operation: "create",
      version: row.version,
      oldValues: undefined,
      newValues: audit(row),
    });
    return ok(row);
  }

  async update(
    tx: TenantTx,
    actor: Actor,
    before: ProjectRow,
    expectedVersion: number,
    values: Partial<ProjectValues> & {
      readonly status?: ProjectRow["status"];
      readonly catalogVersionId?: string;
    },
  ): Promise<Result<ProjectRow, WriteError>> {
    if (before.version !== expectedVersion) {
      return err({ code: "VERSION_CONFLICT" });
    }
    const closing = values.status === "closed" && before.status !== "closed";
    const reopening = values.status === "open" && before.status !== "open";
    const updated = await guarded(tx, (savepoint) =>
      savepoint
        .update(projects)
        .set({
          ...values,
          closedAt: closing ? sql`now()` : reopening ? null : before.closedAt,
          version: sql`${projects.version} + 1`,
          updatedAt: sql`now()`,
        })
        .where(and(eq(projects.id, before.id), eq(projects.version, expectedVersion)))
        .returning(),
    );
    if (!updated.ok) {
      return updated;
    }
    const [row] = updated.value;
    if (row === undefined) {
      return err({ code: "VERSION_CONFLICT" });
    }
    await recordChange(tx, {
      ...actor,
      projectId: row.id,
      visibility: projectVisibility(row.id),
      entity: "project",
      entityId: row.id,
      operation: "update",
      version: row.version,
      oldValues: audit(before),
      newValues: audit(row),
    });
    return ok(row);
  }

  /** Nimmt einen Schaltschrank ins Projekt auf; ist er in einem anderen offenen Projekt, gilt FA-304 (Trigger). */
  async addCabinet(
    tx: TenantTx,
    actor: Actor,
    project: ProjectRow,
    cabinetId: string,
  ): Promise<Result<undefined, WriteError>> {
    const written = await guarded(tx, (savepoint) =>
      savepoint
        .insert(projectControlCabinets)
        .values({ tenantId: actor.tenantId, projectId: project.id, controlCabinetId: cabinetId })
        .onConflictDoNothing()
        .returning({ id: projectControlCabinets.controlCabinetId }),
    );
    if (!written.ok) {
      return written;
    }
    if (written.value.length > 0) {
      await recordChange(tx, {
        ...actor,
        projectId: project.id,
        visibility: projectVisibility(project.id),
        entity: "project",
        entityId: project.id,
        operation: "update",
        version: project.version,
        oldValues: { addedCabinet: null },
        newValues: { addedCabinet: cabinetId },
      });
    }
    return ok(undefined);
  }

  async removeCabinet(
    tx: TenantTx,
    actor: Actor,
    project: ProjectRow,
    cabinetId: string,
  ): Promise<boolean> {
    const removed = await tx
      .delete(projectControlCabinets)
      .where(
        and(
          eq(projectControlCabinets.projectId, project.id),
          eq(projectControlCabinets.controlCabinetId, cabinetId),
        ),
      )
      .returning({ id: projectControlCabinets.controlCabinetId });
    if (removed.length === 0) {
      return false;
    }
    await recordChange(tx, {
      ...actor,
      projectId: project.id,
      visibility: projectVisibility(project.id),
      entity: "project",
      entityId: project.id,
      operation: "update",
      version: project.version,
      oldValues: { removedCabinet: null },
      newValues: { removedCabinet: cabinetId },
    });
    return true;
  }
}
