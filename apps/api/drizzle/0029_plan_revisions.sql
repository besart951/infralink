ALTER TABLE "project_schematic" ADD COLUMN "series_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD COLUMN "heading" jsonb;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD COLUMN "revision_index" text DEFAULT '1' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD COLUMN "initial_drawing" jsonb;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD COLUMN "cases" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD COLUMN "frozen_links" jsonb;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD COLUMN "revision_log" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "project_schematic_series_index_uq" ON "project_schematic" USING btree ("tenant_id","project_id","series_id",lower("revision_index"));--> statement-breakpoint
CREATE UNIQUE INDEX "project_schematic_active_uq" ON "project_schematic" USING btree ("tenant_id","project_id","series_id") WHERE "project_schematic"."status" = 'active';--> statement-breakpoint
ALTER TABLE "project_schematic" ADD CONSTRAINT "project_schematic_status_ck" CHECK ("project_schematic"."status" in ('active','review','archived') and ("project_schematic"."status"='archived') = ("project_schematic"."frozen_links" is not null));
--> statement-breakpoint
-- FA-809/812. Index, Reihe und die beim Import erfasste Zeichnung bleiben unveränderlich.
GRANT UPDATE (status, cases, frozen_links, revision_log) ON TABLE project_schematic TO infralink_app;
