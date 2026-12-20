import { AppSettings } from "../config/app-settings.ts";
import { AllowAnonymous } from "@thallesp/nestjs-better-auth";
import { Controller, HttpCode, Post, Req, Res } from "@nestjs/common";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { z } from "zod";
import { apiError } from "../http/api-error.ts";
import { ZodResponse } from "../http/openapi.ts";
import { DevelopmentAuthService } from "./development-auth.service.ts";

function isLoopback(address: string | undefined): boolean {
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    (address !== undefined && address.startsWith("::ffff:127."))
  );
}

function httpError(error: "IN_PROGRESS" | "UNAVAILABLE"): never {
  switch (error) {
    case "IN_PROGRESS":
      throw apiError(409, "DEV_SIGN_IN_IN_PROGRESS", "Die Dev-Anmeldung läuft bereits.");
    case "UNAVAILABLE":
      throw apiError(404, "NOT_FOUND", "Das konfigurierte Dev-Konto ist nicht verfügbar.");
    default:
      return error satisfies never;
  }
}

@ApiTags("Nur lokale Entwicklung")
@AllowAnonymous()
@Controller("dev/auth")
export class DevelopmentAuthController {
  constructor(
    private readonly developmentAuth: DevelopmentAuthService,
    private readonly settings: AppSettings,
  ) {}

  @Post("sign-in")
  @ApiOperation({
    summary: "Explizit konfigurierte lokale Testsitzung starten",
    description: "Nur in der lokalen Entwicklungsumgebung mit freigegebenem Konto verfügbar.",
  })
  @HttpCode(200)
  @ZodResponse(200, z.object({ ok: z.literal(true) }))
  async signIn(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ readonly ok: true }> {
    if (
      !isLoopback(request.socket.remoteAddress) ||
      request.headers.origin !== this.settings.webOrigin ||
      request.headers.host !== new URL(this.settings.authUrl).host ||
      request.headers.forwarded !== undefined ||
      request.headers["x-forwarded-for"] !== undefined
    ) {
      throw apiError(404, "NOT_FOUND", "Nicht gefunden.");
    }
    const result = await this.developmentAuth.signIn();
    if (!result.ok) {
      return httpError(result.error);
    }
    response.setHeader("Set-Cookie", [...result.value]);
    return { ok: true };
  }
}
