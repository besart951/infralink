import { hardwarePlans } from "./hardware.ts";
export * from "./hardware.ts";
import { hardwareReductions } from "./hardware-reductions.ts";
export * from "./hardware-reductions.ts";
import { functionBlocks } from "./function-blocks.ts";
export * from "./function-blocks.ts";
import { functionReports } from "./function-reports.ts";
export * from "./function-reports.ts";
import { spsHandovers } from "./sps-handovers.ts";
export * from "./sps-handovers.ts";
import { articles } from "./articles.ts";
export * from "./articles.ts";
import { materialReports } from "./material-reports.ts";
export * from "./material-reports.ts";
import { priceBooks } from "./price-books.ts";
export * from "./price-books.ts";
import { costEstimates } from "./cost-estimates.ts";
export * from "./cost-estimates.ts";
import { customerOffers } from "./customer-offers.ts";
export * from "./customer-offers.ts";
import { inspectionRounds } from "./inspection-rounds.ts";
export * from "./inspection-rounds.ts";
import { inspectionPhotos } from "./inspection-photos.ts";
export * from "./inspection-photos.ts";
import { edeComparisons } from "./gms.ts";
export * from "./gms.ts";
import { pilotEntries } from "./pilot.ts";
export * from "./pilot.ts";
import { edeApprovals, edeDeliveries } from "./ede.ts";
export * from "./ede.ts";
import { instanceImports } from "./instance-imports.ts";
export * from "./instance-imports.ts";
import { acceptanceEntries } from "./acceptance-entries.ts";
export * from "./acceptance-entries.ts";
import { labelProfiles } from "./labels.ts";
export * from "./labels.ts";
import { projectSchematics } from "./schematics.ts";
import { b5References } from "./b5-reference.ts";
import { exportJobs } from "./exports.ts";
import { authAccounts, authSessions, authUsers, authVerifications } from "./auth.ts";
import {
  b4Combinations,
  b4Requests,
  designations,
  catalogVersions,
  notificationClasses,
  objectDataTemplates,
  plantCodeRanges,
  stateTexts,
} from "./catalog.ts";
import { auditLog, domainEvents } from "./events.ts";
import { companies, projectMembers, tenantMembers } from "./members.ts";
import { bacnetObjects, fieldDevices } from "./objects.ts";
import { projectTemplateRevisions, projectTemplates } from "./project-templates.ts";
import { projectControlCabinets, projects } from "./projects.ts";
import { fieldDeviceLocks, presence } from "./realtime.ts";
import { comments, controllerRevisions, deviationConfirmations } from "./review.ts";
import {
  buildingGroupIwsCodes,
  buildingGroups,
  controlCabinets,
  controllerPlants,
  iwsCodes,
  mstpDevices,
  plants,
  rooms,
  spsControllers,
} from "./structure.ts";
import { tenants } from "./tenancy.ts";

export * from "./auth.ts";
export * from "./catalog.ts";
export * from "./members.ts";
export * from "./events.ts";
export * from "./objects.ts";
export * from "./projects.ts";
export * from "./schematics.ts";
export * from "./project-templates.ts";
export * from "./realtime.ts";
export * from "./review.ts";
export * from "./structure.ts";
export * from "./tenancy.ts";

/** Alle Tabellen für Drizzle (Abfragen und drizzle-kit). */
export const schema = {
  tenants,
  buildingGroups,
  iwsCodes,
  buildingGroupIwsCodes,
  controlCabinets,
  plants,
  rooms,
  spsControllers,
  controllerPlants,
  mstpDevices,
  fieldDevices,
  bacnetObjects,
  catalogVersions,
  objectDataTemplates,
  stateTexts,
  notificationClasses,
  plantCodeRanges,
  b4Combinations,
  b4Requests,
  designations,
  b5References,
  exportJobs,
  projects,
  projectSchematics,
  hardwarePlans,
  hardwareReductions,
  functionBlocks,
  functionReports,
  spsHandovers,
  articles,
  materialReports,
  priceBooks,
  costEstimates,
  customerOffers,
  inspectionRounds,
  inspectionPhotos,
  acceptanceEntries,
  instanceImports,
  edeDeliveries,
  edeApprovals,
  edeComparisons,
  pilotEntries,
  labelProfiles,
  projectControlCabinets,
  projectTemplates,
  projectTemplateRevisions,
  domainEvents,
  auditLog,
  authUsers,
  authSessions,
  authAccounts,
  authVerifications,
  companies,
  tenantMembers,
  projectMembers,
  fieldDeviceLocks,
  presence,
  controllerRevisions,
  deviationConfirmations,
  comments,
};
export * from "./exports.ts";
export * from "./b5-reference.ts";
