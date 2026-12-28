import { PILOT_ROLES } from "@infralink/domain";
import type { PilotFieldProblem } from "./evidence-form.ts";
import { readEvidence, readAssessment } from "./evidence-form.ts";
import type { GmsProof, PilotAction, PilotSource, PilotTarget } from "@infralink/domain";
import type { PilotEdit } from "./pilot-labels.ts";

export function readPilotForm(
  form: FormData,
  edit: PilotEdit,
  targets: ReadonlyArray<PilotTarget>,
  comparisons: ReadonlyArray<GmsProof>,
): PilotAction | PilotFieldProblem | undefined {
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const source = (name: PilotSource) => ({
    revision: field(name + ".revision"),
    date: field(name + ".date"),
    reference: field(name + ".reference"),
    checksum: field(name + ".checksum").toLowerCase(),
  });
  const reference = field("reference");
  const decision = { reference, basis: field("basis"), reason: field("reason") };
  switch (edit.kind) {
    case "evidence":
      return readEvidence(form, edit, comparisons);
    case "assessment":
      return readAssessment(form);
    case "start": {
      const target = targets.find((item) => item.cabinetId === field("cabinet"));
      return target
        ? {
            kind: edit.kind,
            mode: field("mode") === "pilot" ? "pilot" : "local",
            authorized: form.has("authorized"),
            target,
            from: field("from"),
            until: field("until"),
            environment: field("environment"),
            agreement: field("agreement"),
            software: field("software"),
            catalog: field("catalog"),
            scope: field("scope"),
            exceptions: field("exceptions"),
            plants: source("plants"),
            b5: source("b5"),
            control: source("control"),
            approved: field("approved"),
            restore: field("restore"),
            stopCriteria: field("stopCriteria"),
            fallback: field("fallback"),
            contacts: PILOT_ROLES.map((role) => ({
              role,
              reference: field("role." + role) || null,
            })),
          }
        : undefined;
    }
    case "conflict": {
      const responsible = PILOT_ROLES.find((role) => role === field("responsible"));
      return responsible
        ? {
            kind: edit.kind,
            subject: field("subject"),
            current: field("current"),
            incoming: field("incoming"),
            responsible,
            channel: field("channel"),
            reference,
          }
        : undefined;
    }
    case "clarify":
      return { kind: edit.kind, conflict: edit.conflict, result: field("result"), reference };
    case "resume":
      return { kind: edit.kind, ...decision, retest: field("retest") };
    case "rollback":
    case "stop":
      return { kind: edit.kind, ...decision };
    default:
      return edit satisfies never;
  }
}
