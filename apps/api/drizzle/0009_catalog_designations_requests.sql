CREATE TABLE "b4_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plant_code" smallint NOT NULL,
	"system_part" varchar(3) NOT NULL,
	"apparatus" varchar(3) NOT NULL,
	"reason" text NOT NULL,
	"requested_by" uuid,
	"field_device_id" uuid,
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"catalog_version_id" uuid,
	CONSTRAINT "b4_request_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "b4_request_status_ck" CHECK ("b4_request"."status" in ('open', 'approved', 'rejected')),
	CONSTRAINT "b4_request_plant_code_ck" CHECK ("b4_request"."plant_code" between 1000 and 9999)
);
--> statement-breakpoint
ALTER TABLE "b4_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "designation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"catalog_version_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"code" varchar(3) NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "designation_uq" UNIQUE("tenant_id","catalog_version_id","kind","code"),
	CONSTRAINT "designation_kind_ck" CHECK ("designation"."kind" in ('system-part', 'apparatus'))
);
--> statement-breakpoint
ALTER TABLE "designation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_class" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "object_data_template" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "b4_request" ADD CONSTRAINT "b4_request_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b4_request" ADD CONSTRAINT "b4_request_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designation" ADD CONSTRAINT "designation_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designation" ADD CONSTRAINT "designation_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b4_request_status_ix" ON "b4_request" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "b4_request_catalog_version_ix" ON "b4_request" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "designation_catalog_version_ix" ON "designation" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE POLICY "b4_request_tenant_isolation" ON "b4_request" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "designation_tenant_isolation" ON "designation" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Bezeichnungen gehören zur Katalogversion: nach dem Veröffentlichen unveränderlich (FA-402, FA-403).
CREATE TRIGGER designation_locked BEFORE INSERT OR UPDATE OR DELETE ON designation FOR EACH ROW EXECUTE FUNCTION catalog_entry_immutable();

--> statement-breakpoint
-- delete_tenant kennt die B4-Anträge (sie verweisen auf Katalogversionen).
CREATE OR REPLACE FUNCTION delete_tenant(target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM set_config('app.tenant_delete', target::text, true);
  DELETE FROM public.domain_event WHERE tenant_id = target;
  DELETE FROM public.project_member WHERE tenant_id = target;
  DELETE FROM public.project_control_cabinet WHERE tenant_id = target;
  DELETE FROM public.project WHERE tenant_id = target;
  DELETE FROM public.bacnet_object WHERE tenant_id = target;
  DELETE FROM public.field_device WHERE tenant_id = target;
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
