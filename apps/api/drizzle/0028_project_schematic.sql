CREATE TABLE "project_schematic" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"original" "bytea" NOT NULL,
	"drawing" jsonb NOT NULL,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "project_schematic_bytes_ck" CHECK (octet_length("project_schematic"."original") between 1 and 20971520)
);
--> statement-breakpoint
ALTER TABLE "project_schematic" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD CONSTRAINT "project_schematic_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_schematic" ADD CONSTRAINT "project_schematic_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_schematic_project_ix" ON "project_schematic" USING btree ("tenant_id","project_id");--> statement-breakpoint
CREATE POLICY "project_schematic_tenant_isolation" ON "project_schematic" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
-- FA-801: Das Projekt und das PDF-Original bleiben unveränderlich.
REVOKE UPDATE, DELETE ON TABLE project_schematic FROM infralink_app;--> statement-breakpoint
GRANT UPDATE (drawing, links, version, updated_at) ON TABLE project_schematic TO infralink_app;
