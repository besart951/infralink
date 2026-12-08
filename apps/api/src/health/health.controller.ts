import { Controller, Get } from "@nestjs/common";
import { AllowAnonymous } from "@thallesp/nestjs-better-auth";
import type { HealthStatus } from "./health.service.ts";
import { HealthService } from "./health.service.ts";

@Controller("health")
export class HealthController {
  // Injection allein über den Konstruktortyp: funktioniert nur mit emitDecoratorMetadata.
  constructor(private readonly health: HealthService) {}

  @Get()
  @AllowAnonymous()
  get(): HealthStatus {
    return this.health.check();
  }
}
