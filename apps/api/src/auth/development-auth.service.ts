import { AuthService } from "@thallesp/nestjs-better-auth";
import { Injectable } from "@nestjs/common";
import type { Auth } from "./create-auth.ts";
import { AppSettings } from "../config/app-settings.ts";
import { DevelopmentSignInLinkStore } from "./development-sign-in-link-store.ts";

type DevelopmentSignInError = "IN_PROGRESS" | "UNAVAILABLE";

export type DevelopmentSignInResult =
  | { readonly ok: true; readonly value: ReadonlyArray<string> }
  | { readonly ok: false; readonly error: DevelopmentSignInError };

@Injectable()
export class DevelopmentAuthService {
  constructor(
    private readonly auth: AuthService<Auth>,
    private readonly settings: AppSettings,
    private readonly signInLinks: DevelopmentSignInLinkStore,
  ) {}

  async signIn(): Promise<DevelopmentSignInResult> {
    const email = this.settings.developmentLoginEmail;
    if (email === undefined || !this.signInLinks.begin(email)) {
      return { ok: false, error: "IN_PROGRESS" };
    }
    try {
      await this.auth.api.signInMagicLink({
        body: { email, callbackURL: this.settings.webOrigin },
        headers: new Headers({ origin: this.settings.webOrigin }),
      });
      const url = this.signInLinks.take(email);
      if (url === undefined) {
        return { ok: false, error: "UNAVAILABLE" };
      }
      const verified = await this.auth.instance.handler(
        new Request(url, { headers: new Headers({ origin: this.settings.webOrigin }) }),
      );
      const cookies = verified.headers.getSetCookie();
      if (verified.status < 300 || verified.status >= 400 || cookies.length === 0) {
        return { ok: false, error: "UNAVAILABLE" };
      }
      return { ok: true, value: cookies };
    } finally {
      this.signInLinks.finish(email);
    }
  }
}
