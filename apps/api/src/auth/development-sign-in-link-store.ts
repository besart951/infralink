import { Injectable } from "@nestjs/common";

@Injectable()
export class DevelopmentSignInLinkStore {
  private readonly pending = new Map<string, string | undefined>();

  begin(email: string): boolean {
    if (this.pending.has(email)) {
      return false;
    }
    this.pending.set(email, undefined);
    return true;
  }

  capture(email: string, url: string): boolean {
    if (!this.pending.has(email)) {
      return false;
    }
    this.pending.set(email, url);
    return true;
  }

  take(email: string): string | undefined {
    return this.pending.get(email);
  }

  finish(email: string): void {
    this.pending.delete(email);
  }
}
