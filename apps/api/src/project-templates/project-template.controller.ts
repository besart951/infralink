import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import type { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { TenantHeader, ZodResponse } from "../http/openapi.ts";
import type { TenantContext } from "../tenancy/tenant-context.ts";
import { CurrentTenant, TenantGuard } from "../tenancy/tenant-context.ts";
import {
  createProjectTemplateBody,
  projectTemplateListSchema,
  projectTemplateSchema,
  projectTemplateVersionBody,
  updateProjectTemplateBody,
} from "./project-template.schemas.ts";
import type {
  CreateProjectTemplateBody,
  ProjectTemplateVersionBody,
  UpdateProjectTemplateBody,
} from "./project-template.schemas.ts";
import { toTemplate } from "./project-template.dto.ts";
import { ProjectTemplateService } from "./project-template.service.ts";
import type { ProjectTemplateServiceError } from "./project-template.service.ts";

type Dto<T extends z.ZodType> = z.infer<T>;

function httpError(error: ProjectTemplateServiceError): never {
  switch (error.code) {
    case "NOT_FOUND":
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    case "FORBIDDEN":
      throw apiError(403, "FORBIDDEN", "Dafür fehlen Ihnen die Rechte.");
    case "VERSION_CONFLICT":
      throw apiError(409, "VERSION_CONFLICT", "Die Projektvorlage wurde inzwischen geändert.");
    case "NO_CATALOG":
      throw apiError(409, "NO_CATALOG", "Es gibt noch keine veröffentlichte Katalogversion.");
    case "BASE_MISSING":
      throw apiError(
        409,
        "BASE_MISSING",
        `Die Vorlage ${error.pattern} gibt es in der Katalogversion des Projekts nicht.`,
      );
    case "PR-06":
      throw apiError(
        422,
        "PR-06",
        "Für Räume und Zonen ein Kürzel von R01 bis R99 oder Z01 bis Z99 angeben.",
      );
    case "PATTERN":
      throw apiError(
        400,
        "PATTERN",
        `«${error.pattern}» ist kein gültiges Muster, z. B. AaaUlhNN (Anlageteil, Apparat, Position).`,
      );
    case "OBJECTS":
      throw apiError(400, "OBJECTS", objectsMessage(error.error));
    case "IN_USE":
      throw apiError(
        409,
        "IN_USE",
        `${error.devices} Feldgeräte nutzen diese Projektvorlage; sie lässt sich nicht löschen.`,
      );
    case "BASE_CURRENT":
      throw apiError(409, "BASE_CURRENT", "Die Basis ist bereits auf dem neuesten Stand.");
    case "IN_CATALOG":
      throw apiError(
        409,
        "IN_CATALOG",
        `${error.pattern} gibt es im Katalog; bitte eine Variante davon ableiten.`,
      );
    case "DUPLICATE":
      throw apiError(409, "DUPLICATE", "Diese Variante gibt es im Projekt bereits.");
    default:
      return error satisfies never;
  }
}

function objectsMessage(
  error: Extract<ProjectTemplateServiceError, { code: "OBJECTS" }>["error"],
): string {
  switch (error.code) {
    case "EMPTY":
      return "Eine Projektvorlage braucht mindestens ein Objekt.";
    case "DUPLICATE_ADDRESS":
      return `Die Adresse ${error.address} kommt mehrfach vor.`;
    case "ADDRESS_RANGE":
      return `Die Adresse ${error.address} ist ungültig: zweistellig, bei NC dreistellig.`;
    case "HW_POINTS":
      return `HW-Punkte bei ${error.address} müssen eine Anzahl ab 0 sein (PR-20).`;
    default:
      return error satisfies never;
  }
}

function unwrap<T>(
  result: { ok: true; value: T } | { ok: false; error: ProjectTemplateServiceError },
): T {
  if (!result.ok) {
    httpError(result.error);
  }
  return result.value;
}

/** Projektvorlagen (FA-409 bis FA-413, ADR 0006). */
@ApiTags("Projektvorlagen")
@ApiCookieAuth()
@TenantHeader()
@UseGuards(TenantGuard)
@Controller()
export class ProjectTemplateController {
  constructor(private readonly templates: ProjectTemplateService) {}

  @Get("projects/:id/templates")
  @ZodResponse(200, projectTemplateListSchema)
  async list(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof projectTemplateListSchema>> {
    const list = unwrap(await this.templates.list(context, id));
    return { ...list, templates: list.templates.map(toTemplate) };
  }

  @Post("projects/:id/templates")
  @ZodResponse(201, projectTemplateSchema)
  async create(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createProjectTemplateBody }) body: CreateProjectTemplateBody,
  ): Promise<Dto<typeof projectTemplateSchema>> {
    return toTemplate(unwrap(await this.templates.create(context, id, body)));
  }

  @Get("project-templates/:id")
  @ZodResponse(200, projectTemplateSchema)
  async get(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Dto<typeof projectTemplateSchema>> {
    return toTemplate(unwrap(await this.templates.get(context, id)));
  }

  @Put("project-templates/:id")
  @ZodResponse(200, projectTemplateSchema)
  async update(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateProjectTemplateBody }) body: UpdateProjectTemplateBody,
  ): Promise<Dto<typeof projectTemplateSchema>> {
    return toTemplate(unwrap(await this.templates.update(context, id, body)));
  }

  /** Bestätigen durch Bauherr/MTE (PR-18). */
  @Post("project-templates/:id/confirm")
  @HttpCode(200)
  @ZodResponse(200, projectTemplateSchema)
  async confirm(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: projectTemplateVersionBody }) body: ProjectTemplateVersionBody,
  ): Promise<Dto<typeof projectTemplateSchema>> {
    return toTemplate(unwrap(await this.templates.confirm(context, id, body.version)));
  }

  /** Neuere Basis bewusst übernehmen (FA-413). */
  @Post("project-templates/:id/rebase")
  @HttpCode(200)
  @ZodResponse(200, projectTemplateSchema)
  async rebase(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: projectTemplateVersionBody }) body: ProjectTemplateVersionBody,
  ): Promise<Dto<typeof projectTemplateSchema>> {
    return toTemplate(unwrap(await this.templates.rebase(context, id, body.version)));
  }

  @Delete("project-templates/:id")
  @HttpCode(204)
  @ApiQuery({ name: "version", required: true })
  async remove(
    @CurrentTenant() context: TenantContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("version", ParseIntPipe) version: number,
  ): Promise<void> {
    unwrap(await this.templates.remove(context, id, version));
  }
}
