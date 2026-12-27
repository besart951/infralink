CREATE TABLE "label_profile" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"family_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"controller_id" uuid,
	"project_id" uuid,
	"definition" jsonb NOT NULL,
	"approved_by" uuid NOT NULL,
	CONSTRAINT "label_profile_release_uq" UNIQUE("tenant_id","family_id","version"),
	CONSTRAINT "label_profile_scope_ck" CHECK ("label_profile"."version">0 and case "label_profile"."definition"->>'scope' when 'controller' then "label_profile"."controller_id" is not null and "label_profile"."project_id" is null when 'project' then "label_profile"."project_id" is not null and "label_profile"."controller_id" is null when 'tenant' then "label_profile"."project_id" is null and "label_profile"."controller_id" is null else false end)
);
--> statement-breakpoint
ALTER TABLE "label_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "label_profile" ADD CONSTRAINT "label_profile_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_profile" ADD CONSTRAINT "label_profile_sps_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_profile" ADD CONSTRAINT "label_profile_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "label_profile_name_uq" ON "label_profile" USING btree ("tenant_id",("definition"->>'scope'),(coalesce("project_id"::text,"controller_id"::text,'')),lower("definition"->>'name'),lower("definition"->>'purpose')) WHERE "label_profile"."version" = 1;--> statement-breakpoint
CREATE POLICY "label_profile_tenant_isolation" ON "label_profile" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
-- FA-815: Veröffentlichte Fassungen sind unveränderlich.
REVOKE UPDATE, DELETE ON "label_profile" FROM infralink_app;
