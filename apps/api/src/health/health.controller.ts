import { Controller, Get, Header } from "@nestjs/common";
import { AllowAnonymous } from "@thallesp/nestjs-better-auth";
import type { HealthStatus } from "./health.service.ts";
import { HealthService } from "./health.service.ts";
import { apiError } from "../http/api-error.ts";

@Controller()
export class HealthController {
  // Injection allein über den Konstruktortyp: funktioniert nur mit emitDecoratorMetadata.
  constructor(private readonly health: HealthService) {}

  @Get("health")
  @AllowAnonymous()
  get(): HealthStatus {
    return this.health.check();
  }

  @Get("ready")
  @Header("Cache-Control", "no-store")
  @AllowAnonymous()
  async ready(): Promise<HealthStatus> {
    if (!(await this.health.ready())) {
      throw apiError(503, "NOT_READY", "Dienst noch nicht bereit.");
    }
    return this.health.check();
  }
}
