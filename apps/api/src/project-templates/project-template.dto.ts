import type { TemplateChange } from "@infralink/domain";
import { projectTemplateLabel } from "@infralink/domain";
import type { z } from "zod";
import type { projectTemplateSchema } from "./project-template.schemas.ts";
import type { ProjectTemplateView } from "./project-template.service.ts";

function toChanges(changes: ReadonlyArray<TemplateChange>) {
  return changes.map((change) => ({
    kind: change.kind,
    address: change.address,
    fields:
      change.kind === "changed"
        ? [...change.fields, ...(change.hwPointsChanged ? ["hwPoints"] : [])]
        : [],
  }));
}

/** Antwort für eine Projektvorlage; auch in der Prüfansicht (PR-18). */
export function toTemplate(view: ProjectTemplateView): z.infer<typeof projectTemplateSchema> {
  return {
    id: view.id,
    version: view.version,
    projectId: view.projectId,
    pattern: view.pattern,
    variant: view.variant,
    label: projectTemplateLabel(view.pattern, view.variant),
    title: view.title,
    category: view.category,
    systemPart: view.systemPart,
    apparatus: view.apparatus,
    position: view.position,
    revision: view.revision,
    baseVersion: view.baseVersion,
    status: view.status,
    confirmedAt: view.confirmedAt?.toISOString() ?? null,
    confirmedRevision: view.confirmedRevision,
    b4RequestId: view.b4RequestId,
    deviceCount: view.deviceCount,
    olderDeviceCount: view.olderDeviceCount,
    objects: [...view.objects],
    changes: toChanges(view.changes),
    latestBase:
      view.latestBase === undefined
        ? null
        : { version: view.latestBase.version, changes: toChanges(view.latestBase.changes) },
  };
}
