import { z } from "zod";
import { catalogImportReportSchema } from "../../src/catalog/catalog.schemas.ts";
import { insertId } from "../db/database.fixture.ts";
import type { Harness } from "./harness.ts";
import { master } from "./reference-master.ts";
import { referenceController } from "./reference-controller.ts";

/** T-22 bis T-30. Reale Freigabe und Gerät aus 228 1111 00, getrennte Projektrollen. */
export async function engineeringProject(h: Harness) {
  const { admin } = h.database;
  const projectId = await insertId(
    admin,
    "insert into project(tenant_id,name,start_date,end_date) values ($1,'Lüftung','2026-01-01','2026-12-31')",
    [h.tenant],
  );
  async function member(
    name: string,
    type: "owner" | "planner" | "contractor",
    access?: "edit" | "read-only",
  ) {
    const email = name + "@engineering.example";
    const id = await h.member(type, email);
    if (access) {
      await admin.query(
        "insert into project_member(tenant_id,project_id,user_id,access) values($1,$2,$3,$4)",
        [h.tenant, projectId, id, access],
      );
    }
    return { id, agent: await h.signIn(email) };
  }
  const owner = await member("bau", "owner");
  const { version: catalog } = catalogImportReportSchema.parse(
    (await h.upload(owner.agent, "/catalog-imports", await master(false), "Engineering")).body,
  );
  if (!catalog) {
    throw new Error("Fehlender Katalog");
  }
  await h
    .call(owner.agent, "post", "/catalog-versions/" + catalog.id + "/publish", {
      version: catalog.version,
    })
    .expect(200);
  const { cabinet, plant2111: plantId, controllerB: controllerId } = await referenceController(h);
  await admin.query(
    "insert into project_control_cabinet(tenant_id,project_id,control_cabinet_id) values ($1,$2,$3)",
    [h.tenant, projectId, cabinet],
  );
  const controllerPath = "/controllers/" + controllerId;
  const device = z.object({ id: z.uuid(), version: z.int() }).parse(
    (
      await h
        .call(owner.agent, "post", controllerPath + "/field-devices", {
          plantId,
          systemPart: "R03",
          apparatus: "Vtl",
          templatePattern: "AaaVtlNN",
          position: 14,
          roomNumber: "1-146",
        })
        .expect(201)
    ).body,
  );
  return { owner, member, projectId, cabinet, plantId, controllerId, controllerPath, device };
}
