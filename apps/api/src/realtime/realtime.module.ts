import { Module } from "@nestjs/common";
import { AccountRepository } from "../tenancy/account.repository.ts";
import { LockRepository } from "./lock.repository.ts";
import { RealtimeHub } from "./realtime.hub.ts";
import { RealtimeRepository } from "./realtime.repository.ts";

/** Echtzeit: WebSocket, Live-Updates, Sperre pro Feldgerät und Präsenz (ADR 0001 Abschnitt 5, ADR 0004). */
@Module({
  providers: [RealtimeHub, RealtimeRepository, LockRepository, AccountRepository],
})
export class RealtimeModule {}
