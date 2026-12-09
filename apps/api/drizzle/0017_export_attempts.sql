ALTER TABLE "export_job" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "export_job" ADD COLUMN "claim_token" uuid;--> statement-breakpoint
-- Höchstens 3 Versuche; jeder Versuch erhält eine eigene Kennung, damit ein abgelöster Worker nichts mehr schreibt.
DROP FUNCTION claim_export_job();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION claim_export_job() RETURNS TABLE (job_id uuid, job_tenant uuid, job_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE public.export_job
     SET status = 'failed', error = 'Der Export ist mehrmals abgebrochen.', finished_at = now(),
         claim_token = NULL, updated_at = now()
   WHERE status = 'running' AND updated_at < now() - interval '10 minutes' AND attempts >= 3;
  RETURN QUERY
  UPDATE public.export_job AS job
     SET status = 'running', progress = 0, started_at = now(), updated_at = now(),
         attempts = job.attempts + 1, claim_token = gen_random_uuid()
   WHERE job.id = (
     SELECT candidate.id FROM public.export_job AS candidate
      WHERE candidate.expires_at > now()
        AND (candidate.status = 'queued'
             OR (candidate.status = 'running' AND candidate.updated_at < now() - interval '10 minutes'))
      ORDER BY candidate.created_at
      FOR UPDATE SKIP LOCKED
      LIMIT 1)
  RETURNING job.id, job.tenant_id, job.claim_token;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION claim_export_job() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION claim_export_job() TO infralink_app;
