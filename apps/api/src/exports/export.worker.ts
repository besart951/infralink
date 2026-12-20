import { errorCategory } from "../error-category.ts";
import type { BeforeApplicationShutdown, OnApplicationBootstrap } from "@nestjs/common";
import { Injectable, Logger } from "@nestjs/common";
import pg from "pg";
import { AppSettings } from "../config/app-settings.ts";
import { DatabaseClient } from "../db/database.client.ts";
import { ExportJobRepository } from "./export-job.repository.ts";
import { ExportsService } from "./exports.service.ts";

/** Kanal aus dem Trigger auf `export_job` (Migration 0016). */
const CHANNEL = "export_job";
/** Zusätzliche Abfrage, falls eine Benachrichtigung verloren geht. */
const POLL_MS = 5000;
const RECONNECT_MS = 5000;
/** Aufgeräumt wird selten; abgelaufen ist ein Auftrag nach 24 h. */
const PRUNE_EVERY = 120;

/**
 * Führt Exportaufträge aus (ADR 0005). Jede API-Instanz hat einen Worker; `claim_export_job` vergibt jeden
 * Auftrag genau einmal. Ein Auftrag nach dem anderen, damit grosse Exporte die API nicht ausbremsen.
 */
@Injectable()
export class ExportWorker implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ExportWorker.name);
  private listener: pg.Client | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private stopped = false;
  private ticks = 0;

  constructor(
    private readonly settings: AppSettings,
    private readonly database: DatabaseClient,
    private readonly jobs: ExportJobRepository,
    private readonly exports: ExportsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // Ohne Datenbank (z. B. OpenAPI-Export) startet die App trotzdem; LISTEN versucht es weiter.
    void this.listen();
    this.timer = setInterval(() => this.tick(), POLL_MS);
    this.wake();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    await this.listener?.end().catch(() => undefined);
    // Ein laufender Auftrag wird fertig geschrieben; sonst nimmt ihn eine andere Instanz nach 10 Minuten.
    await this.running?.catch(() => undefined);
  }

  private tick(): void {
    this.ticks += 1;
    if (this.ticks % PRUNE_EVERY === 0) {
      this.jobs.prune(this.database.db).catch((error: unknown) => {
        this.logger.warn(`Abgelaufene Exporte löschen fehlgeschlagen: ${errorCategory(error)}`);
      });
    }
    this.wake();
  }

  /** Aufträge abarbeiten; läuft schon eine Runde, folgt danach eine weitere. */
  private wake(): void {
    if (this.stopped) {
      return;
    }
    if (this.running !== undefined) {
      this.again = true;
      return;
    }
    this.running = this.drain().finally(() => {
      this.running = undefined;
      if (this.again) {
        this.again = false;
        this.wake();
      }
    });
  }

  private async drain(): Promise<void> {
    try {
      for (;;) {
        if (this.stopped) {
          return;
        }
        const job = await this.jobs.claim(this.database.db);
        if (job === undefined) {
          return;
        }
        await this.exports.run(job);
      }
    } catch (error: unknown) {
      this.logger.warn(`Exportaufträge holen fehlgeschlagen: ${errorCategory(error)}`);
    }
  }

  private async listen(): Promise<void> {
    if (this.stopped) {
      return;
    }
    const client = new pg.Client({ connectionString: this.settings.databaseUrl });
    client.on("notification", () => this.wake());
    client.on("error", (error) => {
      this.logger.warn(`LISTEN export_job getrennt: ${errorCategory(error)}`);
      void client.end().catch(() => undefined);
      if (this.listener === client) {
        this.listener = undefined;
        this.retry = setTimeout(() => void this.listen(), RECONNECT_MS);
      }
    });
    try {
      await client.connect();
      if (this.stopped) {
        await client.end();
        return;
      }
      await client.query(`LISTEN ${CHANNEL}`);
      this.listener = client;
    } catch {
      await client.end().catch(() => undefined);
      this.retry = setTimeout(() => void this.listen(), RECONNECT_MS);
    }
  }
}
