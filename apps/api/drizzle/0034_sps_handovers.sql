CREATE TABLE "sps_handover" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"controller_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"name" text NOT NULL,
	"controller_name" text NOT NULL,
	"project_name" text NOT NULL,
	"revision_number" integer,
	"sheets" jsonb NOT NULL,
	CONSTRAINT "sps_handover_version_uq" UNIQUE("tenant_id","project_id","controller_id","version"),
	CONSTRAINT "sps_handover_revision_uq" UNIQUE("tenant_id","controller_id","revision_number"),
	CONSTRAINT "sps_handover_name_ck" CHECK (length(trim("sps_handover"."name")) between 1 and 120),
	CONSTRAINT "sps_handover_version_ck" CHECK ("sps_handover"."version">0)
);
--> statement-breakpoint
ALTER TABLE "sps_handover" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sps_handover" ADD CONSTRAINT "sps_handover_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sps_handover" ADD CONSTRAINT "sps_handover_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sps_handover" ADD CONSTRAINT "sps_handover_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sps_handover" ADD CONSTRAINT "sps_handover_revision_fk" FOREIGN KEY ("tenant_id","controller_id","revision_number") REFERENCES "public"."controller_revision"("tenant_id","controller_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "sps_handover_tenant_isolation" ON "sps_handover" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON sps_handover FROM infralink_app;
