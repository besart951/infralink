CREATE TABLE "article" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"family_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"definition" jsonb NOT NULL,
	"approved_by" uuid NOT NULL,
	CONSTRAINT "article_family_uq" UNIQUE("tenant_id","family_id","version"),
	CONSTRAINT "article_version_ck" CHECK ("article"."version">0)
);
--> statement-breakpoint
ALTER TABLE "article" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "material_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"name" text NOT NULL,
	"project_name" text NOT NULL,
	"lines" jsonb NOT NULL,
	"totals" jsonb NOT NULL,
	CONSTRAINT "material_report_version_uq" UNIQUE("tenant_id","project_id","version"),
	CONSTRAINT "material_report_tenant_project_uq" UNIQUE("tenant_id","project_id","id"),
	CONSTRAINT "material_report_name_ck" CHECK (length(trim("material_report"."name")) between 1 and 120),
	CONSTRAINT "material_report_version_ck" CHECK ("material_report"."version">0)
);
--> statement-breakpoint
ALTER TABLE "material_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "article" ADD CONSTRAINT "article_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_report" ADD CONSTRAINT "material_report_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_report" ADD CONSTRAINT "material_report_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "article_name_uq" ON "article" USING btree ("tenant_id",lower(trim("definition"->>'manufacturer')),lower(trim("definition"->>'number'))) WHERE "article"."version"=1;--> statement-breakpoint
CREATE POLICY "article_tenant_isolation" ON "article" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "material_report_tenant_isolation" ON "material_report" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON article, material_report FROM infralink_app;
