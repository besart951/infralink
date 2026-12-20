import { Injectable } from "@nestjs/common";

import { DatabaseClient } from "../db/database.client.ts";

export type HealthStatus = { readonly status: "ok" };

@Injectable()
export class HealthService {
  constructor(private readonly database: DatabaseClient) {}

  private probe: Promise<boolean> | undefined;
  /** Bei ausgelastetem Pool wartet höchstens eine gemeinsame Prüfanfrage auf eine Verbindung. */
  ready(): Promise<boolean> {
    this.probe ??= this.database.ready().finally(() => {
      this.probe = undefined;
    });
    return this.probe;
  }

  check(): HealthStatus {
    return { status: "ok" };
  }
}
