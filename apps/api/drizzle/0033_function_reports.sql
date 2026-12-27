CREATE TABLE "function_block" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"family_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"definition" jsonb NOT NULL,
	"approved_by" uuid NOT NULL,
	CONSTRAINT "function_block_family_uq" UNIQUE("tenant_id","family_id","version"),
	CONSTRAINT "function_block_version_ck" CHECK ("function_block"."version">0)
);
--> statement-breakpoint
ALTER TABLE "function_block" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "function_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"controller_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"project_name" text NOT NULL,
	"controller_name" text NOT NULL,
	"items" jsonb NOT NULL,
	CONSTRAINT "function_report_version_uq" UNIQUE("tenant_id","project_id","controller_id","version"),
	CONSTRAINT "function_report_version_ck" CHECK ("function_report"."version">0)
);
--> statement-breakpoint
ALTER TABLE "function_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "function_block" ADD CONSTRAINT "function_block_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "function_report" ADD CONSTRAINT "function_report_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "function_report" ADD CONSTRAINT "function_report_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "function_report" ADD CONSTRAINT "function_report_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "function_block_name_uq" ON "function_block" USING btree ("tenant_id",lower(trim("definition"->>'name'))) WHERE "function_block"."version"=1;--> statement-breakpoint
CREATE POLICY "function_block_tenant_isolation" ON "function_block" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "function_report_tenant_isolation" ON "function_report" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON function_block, function_report FROM infralink_app;
