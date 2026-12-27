CREATE TABLE "hardware_plan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"modules" jsonb NOT NULL,
	"needs" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	CONSTRAINT "hardware_plan_version_uq" UNIQUE("tenant_id","controller_id","version"),
	CONSTRAINT "hardware_plan_version_ck" CHECK ("hardware_plan"."version">0)
);
--> statement-breakpoint
ALTER TABLE "hardware_plan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hardware_plan" ADD CONSTRAINT "hardware_plan_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hardware_plan" ADD CONSTRAINT "hardware_plan_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "hardware_plan_tenant_isolation" ON "hardware_plan" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
-- FA-816: Belegungen sind unveränderliche Stände.
REVOKE UPDATE, DELETE ON "hardware_plan" FROM infralink_app;
