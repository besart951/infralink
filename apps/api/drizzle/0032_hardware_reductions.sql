CREATE TABLE "hardware_reduction" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"object_id" uuid NOT NULL,
	"do_count" smallint NOT NULL,
	"ao_count" smallint NOT NULL,
	"di_count" smallint NOT NULL,
	"ai_count" smallint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hardware_reduction" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hardware_reduction" ADD CONSTRAINT "hardware_reduction_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hardware_reduction" ADD CONSTRAINT "hardware_reduction_plan_fk" FOREIGN KEY ("tenant_id","controller_id","version") REFERENCES "public"."hardware_plan"("tenant_id","controller_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hardware_reduction_plan_ix" ON "hardware_reduction" USING btree ("tenant_id","controller_id","version");--> statement-breakpoint
CREATE POLICY "hardware_reduction_tenant_isolation" ON "hardware_reduction" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON "hardware_reduction" FROM infralink_app;
--> statement-breakpoint
-- FA-816: Auch ein zwischen zwei Abrufen entfallener Anschluss bleibt ungültig.
CREATE FUNCTION remember_hardware_reduction() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  remaining public.bacnet_object%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.controller_id = OLD.controller_id THEN
    IF NEW.hw_do >= OLD.hw_do AND NEW.hw_ao >= OLD.hw_ao AND NEW.hw_di >= OLD.hw_di AND NEW.hw_ai >= OLD.hw_ai THEN
      RETURN NULL;
    END IF;
    remaining := NEW;
  END IF;
  INSERT INTO public.hardware_reduction(tenant_id, controller_id, version, object_id, do_count, ao_count, di_count, ai_count)
  SELECT OLD.tenant_id, OLD.controller_id, p.version, OLD.id,
         coalesce(remaining.hw_do,0), coalesce(remaining.hw_ao,0), coalesce(remaining.hw_di,0), coalesce(remaining.hw_ai,0)
    FROM public.hardware_plan p
    WHERE p.tenant_id = OLD.tenant_id AND p.controller_id = OLD.controller_id
    ORDER BY p.version DESC LIMIT 1;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER hardware_point_reduction
AFTER UPDATE OF hw_do, hw_ao, hw_di, hw_ai, controller_id OR DELETE ON bacnet_object
FOR EACH ROW EXECUTE FUNCTION remember_hardware_reduction();
