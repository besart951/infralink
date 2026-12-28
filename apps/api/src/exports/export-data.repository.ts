import type { CatalogContent } from "@infralink/domain";
import { Injectable } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import type { TenantTx } from "../db/database.ts";
import {
  b5References,
  authUsers,
  bacnetObjects,
  buildingGroupIwsCodes,
  buildingGroups,
  catalogVersions,
  comments,
  companies,
  controlCabinets,
  controllerPlants,
  controllerRevisions,
  deviationConfirmations,
  fieldDevices,
  iwsCodes,
  mstpDevices,
  plants,
  projectControlCabinets,
  projectMembers,
  labelProfiles,
  hardwarePlans,
  hardwareReductions,
  functionBlocks,
  functionReports,
  spsHandovers,
  articles,
  materialReports,
  inspectionRounds,
  inspectionPhotos,
  acceptanceEntries,
  instanceImports,
  edeApprovals,
  edeComparisons,
  pilotEntries,
  edeDeliveries,
  projectSchematics,
  projects,
  rooms,
  spsControllers,
  tenantMembers,
  tenants,
} from "../db/schema/index.ts";

type Row<T extends { $inferSelect: unknown }> = T["$inferSelect"];

/** Inhalt des Mandanten-Exports (Schemaversion 1). */
export type TenantData = {
  readonly tenant: Row<typeof tenants> | undefined;
  readonly companies: ReadonlyArray<Row<typeof companies>>;
  readonly members: ReadonlyArray<{
    readonly member: Row<typeof tenantMembers>;
    readonly name: string;
    readonly email: string;
    readonly code: string | null;
  }>;
  readonly buildingGroups: ReadonlyArray<Row<typeof buildingGroups>>;
  readonly iwsCodes: ReadonlyArray<Row<typeof iwsCodes>>;
  readonly buildingGroupIwsCodes: ReadonlyArray<Row<typeof buildingGroupIwsCodes>>;
  readonly controlCabinets: ReadonlyArray<Row<typeof controlCabinets>>;
  readonly plants: ReadonlyArray<Row<typeof plants>>;
  readonly rooms: ReadonlyArray<Row<typeof rooms>>;
  readonly b5References: ReadonlyArray<Row<typeof b5References>>;
  readonly spsControllers: ReadonlyArray<Row<typeof spsControllers>>;
  readonly controllerPlants: ReadonlyArray<Row<typeof controllerPlants>>;
  readonly mstpDevices: ReadonlyArray<Row<typeof mstpDevices>>;
  readonly fieldDevices: ReadonlyArray<Row<typeof fieldDevices>>;
  readonly bacnetObjects: ReadonlyArray<Row<typeof bacnetObjects>>;
  readonly projects: ReadonlyArray<Row<typeof projects>>;
  readonly projectControlCabinets: ReadonlyArray<Row<typeof projectControlCabinets>>;
  readonly labelProfiles: ReadonlyArray<Row<typeof labelProfiles>>;
  readonly hardwarePlans: ReadonlyArray<Row<typeof hardwarePlans>>;
  readonly hardwareReductions: ReadonlyArray<Row<typeof hardwareReductions>>;
  readonly functionBlocks: ReadonlyArray<Row<typeof functionBlocks>>;
  readonly functionReports: ReadonlyArray<Row<typeof functionReports>>;
  readonly spsHandovers: ReadonlyArray<Row<typeof spsHandovers>>;
  readonly articles: ReadonlyArray<Row<typeof articles>>;
  readonly materialReports: ReadonlyArray<Row<typeof materialReports>>;
  readonly inspectionPhotos: ReadonlyArray<
    Omit<Row<typeof inspectionPhotos>, "content"> & { jpegBase64: string }
  >;
  readonly inspectionRounds: ReadonlyArray<Row<typeof inspectionRounds>>;
  readonly acceptanceEntries: ReadonlyArray<Row<typeof acceptanceEntries>>;
  readonly instanceImports: ReadonlyArray<Row<typeof instanceImports>>;
  readonly edeDeliveries: ReadonlyArray<
    Omit<Row<typeof edeDeliveries>, "archive"> & { readonly archiveBase64: string }
  >;
  readonly edeApprovals: ReadonlyArray<Row<typeof edeApprovals>>;
  readonly edeComparisons: ReadonlyArray<Row<typeof edeComparisons>>;
  readonly pilotEntries: ReadonlyArray<Row<typeof pilotEntries>>;
  readonly projectSchematics: ReadonlyArray<
    Omit<Row<typeof projectSchematics>, "original"> & { readonly originalBase64: string }
  >;
  readonly projectMembers: ReadonlyArray<Row<typeof projectMembers>>;
  readonly catalogVersions: ReadonlyArray<
    Row<typeof catalogVersions> & { readonly content: CatalogContent }
  >;
  readonly controllerRevisions: ReadonlyArray<Row<typeof controllerRevisions>>;
  readonly comments: ReadonlyArray<Row<typeof comments>>;
  readonly deviationConfirmations: ReadonlyArray<Row<typeof deviationConfirmations>>;
};

/**
 * Vollständiger Datenexport eines Mandanten als JSON (Pflichtenheft 6.5, 7.5): alle Tabellen normalisiert mit
 * ihren IDs, damit sich die Struktur Gebäudegruppe bis BACnet-Objekt ohne InfraLink wieder aufbauen lässt.
 * RLS begrenzt jede Abfrage auf den Mandanten der Transaktion.
 */
@Injectable()
export class ExportDataRepository {
  async references(tx: TenantTx, cabinetId: string, tenantId: string) {
    return tx
      .select({ gaDevice: b5References.gaDevice, source: b5References.source })
      .from(b5References)
      .innerJoin(spsControllers, eq(spsControllers.id, b5References.controllerId))
      .where(
        and(
          eq(spsControllers.controlCabinetId, cabinetId),
          eq(spsControllers.tenantId, tenantId),
          eq(b5References.tenantId, tenantId),
        ),
      );
  }
  async tenantData(
    tx: TenantTx,
    tenantId: string,
    catalogContent: (versionId: string) => Promise<CatalogContent>,
  ): Promise<TenantData> {
    const [tenant] = await tx.select().from(tenants).where(eq(tenants.id, tenantId));
    const companyRows = await tx
      .select()
      .from(companies)
      .where(eq(companies.tenantId, tenantId))
      .orderBy(asc(companies.name));
    const members = await tx
      .select({
        member: tenantMembers,
        name: authUsers.name,
        email: authUsers.email,
        code: authUsers.code,
      })
      .from(tenantMembers)
      .innerJoin(authUsers, eq(authUsers.id, tenantMembers.userId))
      .where(eq(tenantMembers.tenantId, tenantId))
      .orderBy(asc(authUsers.email));
    const structure = {
      buildingGroups: await tx
        .select()
        .from(buildingGroups)
        .where(eq(buildingGroups.tenantId, tenantId))
        .orderBy(asc(buildingGroups.number)),
      iwsCodes: await tx.select().from(iwsCodes).where(eq(iwsCodes.tenantId, tenantId)),
      buildingGroupIwsCodes: await tx
        .select()
        .from(buildingGroupIwsCodes)
        .where(eq(buildingGroupIwsCodes.tenantId, tenantId)),
      controlCabinets: await tx
        .select()
        .from(controlCabinets)
        .where(eq(controlCabinets.tenantId, tenantId)),
      plants: await tx
        .select()
        .from(plants)
        .where(eq(plants.tenantId, tenantId))
        .orderBy(asc(plants.code)),
      rooms: await tx.select().from(rooms).where(eq(rooms.tenantId, tenantId)),
      b5References: await tx.select().from(b5References).where(eq(b5References.tenantId, tenantId)),
      spsControllers: await tx
        .select()
        .from(spsControllers)
        .where(eq(spsControllers.tenantId, tenantId)),
      controllerPlants: await tx
        .select()
        .from(controllerPlants)
        .where(eq(controllerPlants.tenantId, tenantId)),
      mstpDevices: await tx.select().from(mstpDevices).where(eq(mstpDevices.tenantId, tenantId)),
    };
    const fieldDeviceRows = await tx
      .select()
      .from(fieldDevices)
      .where(eq(fieldDevices.tenantId, tenantId));
    const objectRows = await tx
      .select()
      .from(bacnetObjects)
      .where(eq(bacnetObjects.tenantId, tenantId));
    const plans = await tx
      .select()
      .from(projectSchematics)
      .where(eq(projectSchematics.tenantId, tenantId));
    const projectData = {
      labelProfiles: await tx
        .select()
        .from(labelProfiles)
        .where(eq(labelProfiles.tenantId, tenantId)),
      hardwarePlans: await tx
        .select()
        .from(hardwarePlans)
        .where(eq(hardwarePlans.tenantId, tenantId)),
      hardwareReductions: await tx
        .select()
        .from(hardwareReductions)
        .where(eq(hardwareReductions.tenantId, tenantId)),
      functionBlocks: await tx
        .select()
        .from(functionBlocks)
        .where(eq(functionBlocks.tenantId, tenantId)),
      functionReports: await tx
        .select()
        .from(functionReports)
        .where(eq(functionReports.tenantId, tenantId)),
      spsHandovers: await tx.select().from(spsHandovers).where(eq(spsHandovers.tenantId, tenantId)),
      articles: await tx.select().from(articles).where(eq(articles.tenantId, tenantId)),
      materialReports: await tx
        .select()
        .from(materialReports)
        .where(eq(materialReports.tenantId, tenantId)),
      inspectionPhotos: (
        await tx.select().from(inspectionPhotos).where(eq(inspectionPhotos.tenantId, tenantId))
      ).map(({ content, ...photo }) => ({ ...photo, jpegBase64: content.toString("base64") })),
      inspectionRounds: await tx
        .select()
        .from(inspectionRounds)
        .where(eq(inspectionRounds.tenantId, tenantId)),
      acceptanceEntries: await tx
        .select()
        .from(acceptanceEntries)
        .where(eq(acceptanceEntries.tenantId, tenantId)),
      projectSchematics: plans.map(({ original, ...plan }) => ({
        ...plan,
        originalBase64: original.toString("base64"),
      })),
      projects: await tx.select().from(projects).where(eq(projects.tenantId, tenantId)),
      projectControlCabinets: await tx
        .select()
        .from(projectControlCabinets)
        .where(eq(projectControlCabinets.tenantId, tenantId)),
      projectMembers: await tx
        .select()
        .from(projectMembers)
        .where(eq(projectMembers.tenantId, tenantId)),
    };
    const versions = await tx
      .select()
      .from(catalogVersions)
      .where(eq(catalogVersions.tenantId, tenantId))
      .orderBy(asc(catalogVersions.createdAt));
    const catalogs: Array<Row<typeof catalogVersions> & { readonly content: CatalogContent }> = [];
    for (const version of versions) {
      catalogs.push({ ...version, content: await catalogContent(version.id) });
    }
    const review = {
      pilotEntries: await tx.select().from(pilotEntries).where(eq(pilotEntries.tenantId, tenantId)),
      instanceImports: await tx
        .select()
        .from(instanceImports)
        .where(eq(instanceImports.tenantId, tenantId)),
      edeDeliveries: (
        await tx.select().from(edeDeliveries).where(eq(edeDeliveries.tenantId, tenantId))
      ).map(({ archive, ...delivery }) => ({
        ...delivery,
        archiveBase64: archive.toString("base64"),
      })),
      edeApprovals: await tx.select().from(edeApprovals).where(eq(edeApprovals.tenantId, tenantId)),
      edeComparisons: await tx
        .select()
        .from(edeComparisons)
        .where(eq(edeComparisons.tenantId, tenantId)),
      controllerRevisions: await tx
        .select()
        .from(controllerRevisions)
        .where(eq(controllerRevisions.tenantId, tenantId)),
      comments: await tx.select().from(comments).where(eq(comments.tenantId, tenantId)),
      deviationConfirmations: await tx
        .select()
        .from(deviationConfirmations)
        .where(eq(deviationConfirmations.tenantId, tenantId)),
    };
    return {
      tenant,
      companies: companyRows,
      members,
      ...structure,
      fieldDevices: fieldDeviceRows,
      bacnetObjects: objectRows,
      ...projectData,
      catalogVersions: catalogs,
      ...review,
    };
  }
}
