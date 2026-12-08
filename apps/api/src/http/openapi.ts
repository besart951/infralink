import { applyDecorators } from "@nestjs/common";
import { ApiHeader, ApiResponse } from "@nestjs/swagger";
import type { SchemaObject } from "@nestjs/swagger";
import { z } from "zod";
import { TENANT_HEADER } from "../tenancy/tenant-context.ts";

/** Antwort im OpenAPI-Dokument aus demselben Zod-Schema wie im Code, damit der Client exakt typisiert ist. */
export function ZodResponse(status: number, schema: z.ZodType): MethodDecorator & ClassDecorator {
  const jsonSchema: unknown = z.toJSONSchema(schema, { target: "openapi-3.0", io: "output" });
  if (!isSchemaObject(jsonSchema)) {
    throw new Error("Zod lieferte kein JSON-Schema-Objekt");
  }
  return applyDecorators(ApiResponse({ status, schema: jsonSchema }));
}

/** Zod erzeugt mit `target: "openapi-3.0"` ein OpenAPI-Schema; die Typen der beiden Pakete kennen sich nicht. */
function isSchemaObject(value: unknown): value is SchemaObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Endpunkte im Mandantenkontext verlangen den Header `X-Tenant-Id` (ADR 0003). */
export function TenantHeader(): MethodDecorator & ClassDecorator {
  return applyDecorators(
    ApiHeader({ name: TENANT_HEADER, required: true, schema: { type: "string", format: "uuid" } }),
  );
}
