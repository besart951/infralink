import { Injectable } from "@nestjs/common";
import { AuthService } from "@thallesp/nestjs-better-auth";
import type { Auth } from "../auth/create-auth.ts";
import { AppSettings } from "../config/app-settings.ts";

/** Schickt einem eingeladenen Konto einen Magic Link (FA-103). */
@Injectable()
export class SignInLinks {
  constructor(
    private readonly auth: AuthService<Auth>,
    private readonly settings: AppSettings,
  ) {}

  async send(email: string): Promise<void> {
    await this.auth.api.signInMagicLink({
      body: { email, callbackURL: this.settings.webOrigin },
      headers: new Headers(),
    });
  }
}
