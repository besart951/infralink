CREATE TABLE "export_job" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" varchar(24) NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(16) DEFAULT 'queued' NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"file_name" text,
	"content_type" text,
	"content" "bytea",
	"error" text,
	"created_by" uuid NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"expires_at" timestamp with time zone DEFAULT now() + interval '24 hours' NOT NULL,
	CONSTRAINT "export_job_progress_ck" CHECK ("export_job"."progress" between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "export_job" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_user" ADD COLUMN "code" varchar(32);--> statement-breakpoint
ALTER TABLE "bacnet_object" ADD COLUMN "changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bacnet_object" ADD COLUMN "changed_by_code" varchar(32);--> statement-breakpoint
ALTER TABLE "field_device" ADD COLUMN "changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "field_device" ADD COLUMN "changed_by_code" varchar(32);--> statement-breakpoint
ALTER TABLE "export_job" ADD CONSTRAINT "export_job_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "export_job_queue_ix" ON "export_job" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "export_job_owner_ix" ON "export_job" USING btree ("tenant_id","created_by","created_at");--> statement-breakpoint
CREATE POLICY "export_job_tenant_isolation" ON "export_job" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
-- Exportaufträge (ADR 0005): der Worker holt den nächsten Auftrag über alle Mandanten, genau einmal. Hängt ein
-- Auftrag seit 10 Minuten ohne Fortschritt auf «running» (Neustart), wird er neu vergeben.
CREATE OR REPLACE FUNCTION claim_export_job() RETURNS TABLE (job_id uuid, job_tenant uuid) LANGUAGE sql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  UPDATE public.export_job AS job
     SET status = 'running', progress = 0, started_at = now(), updated_at = now()
   WHERE job.id = (
     SELECT candidate.id FROM public.export_job AS candidate
      WHERE candidate.status = 'queued'
         OR (candidate.status = 'running' AND candidate.updated_at < now() - interval '10 minutes')
      ORDER BY candidate.created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1)
  RETURNING job.id, job.tenant_id;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION claim_export_job() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION claim_export_job() TO infralink_app;
--> statement-breakpoint
-- Abgelaufene Aufträge samt Datei löschen (24 h).
CREATE OR REPLACE FUNCTION prune_export_jobs() RETURNS bigint LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  deleted bigint;
BEGIN
  DELETE FROM public.export_job WHERE expires_at < now();
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION prune_export_jobs() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION prune_export_jobs() TO infralink_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION export_job_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('export_job', '');
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER export_job_after_insert AFTER INSERT ON export_job FOR EACH STATEMENT EXECUTE FUNCTION export_job_notify();
--> statement-breakpoint
-- delete_tenant kennt die Exportaufträge.
CREATE OR REPLACE FUNCTION delete_tenant(target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM set_config('app.tenant_delete', target::text, true);
  DELETE FROM public.domain_event WHERE tenant_id = target;
  DELETE FROM public.export_job WHERE tenant_id = target;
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
