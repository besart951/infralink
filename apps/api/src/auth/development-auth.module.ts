import { Module } from "@nestjs/common";
import { DevelopmentAuthController } from "./development-auth.controller.ts";
import { DevelopmentAuthService } from "./development-auth.service.ts";

@Module({
  controllers: [DevelopmentAuthController],
  providers: [DevelopmentAuthService],
})
export class DevelopmentAuthModule {}
