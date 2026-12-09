CREATE TABLE "project_template_revision" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_template_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"title" text NOT NULL,
	"objects" jsonb NOT NULL,
	CONSTRAINT "project_template_revision_uq" UNIQUE("tenant_id","project_template_id","revision")
);
--> statement-breakpoint
ALTER TABLE "project_template_revision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"pattern" varchar(16) NOT NULL,
	"variant" smallint NOT NULL,
	"title" text NOT NULL,
	"category" text DEFAULT '' NOT NULL,
	"system_part" varchar(3) NOT NULL,
	"apparatus" varchar(3) NOT NULL,
	"position" varchar(2) NOT NULL,
	"base_catalog_version_id" uuid,
	"base_version" integer,
	"revision" integer DEFAULT 1 NOT NULL,
	"objects" jsonb NOT NULL,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone,
	"b4_request_id" uuid,
	"created_by" uuid,
	CONSTRAINT "project_template_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "project_template_variant_uq" UNIQUE("tenant_id","project_id","pattern","variant"),
	CONSTRAINT "project_template_variant_ck" CHECK ("project_template"."variant" >= 2),
	CONSTRAINT "project_template_status_ck" CHECK ("project_template"."status" in ('open', 'confirmed')),
	CONSTRAINT "project_template_base_ck" CHECK (("project_template"."base_catalog_version_id" is null) = ("project_template"."base_version" is null))
);
--> statement-breakpoint
ALTER TABLE "project_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "field_device" DROP CONSTRAINT "field_device_template_fk";
--> statement-breakpoint
ALTER TABLE "field_device" ADD COLUMN "project_template_id" uuid;--> statement-breakpoint
ALTER TABLE "field_device" ADD COLUMN "catalog_template_pattern" varchar(16) GENERATED ALWAYS AS (case when project_template_id is null then template_pattern end) STORED;--> statement-breakpoint
ALTER TABLE "project_template_revision" ADD CONSTRAINT "project_template_revision_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_template_revision" ADD CONSTRAINT "project_template_revision_template_fk" FOREIGN KEY ("tenant_id","project_template_id") REFERENCES "public"."project_template"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_template" ADD CONSTRAINT "project_template_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_template" ADD CONSTRAINT "project_template_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_template" ADD CONSTRAINT "project_template_base_catalog_fk" FOREIGN KEY ("tenant_id","base_catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_template" ADD CONSTRAINT "project_template_b4_request_fk" FOREIGN KEY ("tenant_id","b4_request_id") REFERENCES "public"."b4_request"("tenant_id","id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_template_project_ix" ON "project_template" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "field_device" ADD CONSTRAINT "field_device_project_template_fk" FOREIGN KEY ("tenant_id","project_template_id") REFERENCES "public"."project_template"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_device" ADD CONSTRAINT "field_device_template_fk" FOREIGN KEY ("tenant_id","catalog_version_id","catalog_template_pattern") REFERENCES "public"."object_data_template"("tenant_id","catalog_version_id","pattern") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "field_device_project_template_ix" ON "field_device" USING btree ("project_template_id");--> statement-breakpoint
CREATE POLICY "project_template_revision_tenant_isolation" ON "project_template_revision" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "project_template_tenant_isolation" ON "project_template" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- delete_tenant kennt die Projektvorlagen (ADR 0006).
CREATE OR REPLACE FUNCTION delete_tenant(target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM set_config('app.tenant_delete', target::text, true);
  DELETE FROM public.domain_event WHERE tenant_id = target;
  DELETE FROM public.export_job WHERE tenant_id = target;
  DELETE FROM public.project_member WHERE tenant_id = target;
  DELETE FROM public.project_control_cabinet WHERE tenant_id = target;
  DELETE FROM public.bacnet_object WHERE tenant_id = target;
  DELETE FROM public.field_device WHERE tenant_id = target;
  DELETE FROM public.project_template_revision WHERE tenant_id = target;
  DELETE FROM public.project_template WHERE tenant_id = target;
  DELETE FROM public.project WHERE tenant_id = target;
  DELETE FROM public.mstp_device WHERE tenant_id = target;
  DELETE FROM public.controller_plant WHERE tenant_id = target;
  DELETE FROM public.sps_controller WHERE tenant_id = target;
  DELETE FROM public.room WHERE tenant_id = target;
  DELETE FROM public.plant WHERE tenant_id = target;
  DELETE FROM public.control_cabinet WHERE tenant_id = target;
  DELETE FROM public.building_group_iws_code WHERE tenant_id = target;
  DELETE FROM public.iws_code WHERE tenant_id = target;
  DELETE FROM public.building_group WHERE tenant_id = target;
  DELETE FROM public.b4_request WHERE tenant_id = target;
  DELETE FROM public.catalog_version WHERE tenant_id = target;
  DELETE FROM public.tenant_member WHERE tenant_id = target;
  DELETE FROM public.company WHERE tenant_id = target;
  DELETE FROM public.tenant WHERE id = target;
  PERFORM set_config('app.tenant_delete', '', true);
END
$$;
