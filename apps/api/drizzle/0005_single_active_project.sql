-- Ein Schaltschrank ist zur selben Zeit höchstens in einem aktiven (offenen) Projekt (FA-304, geklärt am 8.12.2026).
-- Der Trigger sperrt die Zeile des Schaltschranks, damit zwei gleichzeitige Zuweisungen nacheinander geprüft werden.
-- Die Meldung nennt das andere Projekt; der Code 23P04 ist frei gewählt und wird in der API zu FA-304.
CREATE OR REPLACE FUNCTION project_cabinet_single_active() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  other_name text;
  cabinet uuid;
BEGIN
  IF TG_TABLE_NAME = 'project_control_cabinet' THEN
    PERFORM 1 FROM public.control_cabinet WHERE tenant_id = NEW.tenant_id AND id = NEW.control_cabinet_id FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.project WHERE tenant_id = NEW.tenant_id AND id = NEW.project_id AND status = 'open') THEN
      RETURN NEW;
    END IF;
    SELECT p.name INTO other_name
      FROM public.project_control_cabinet pc
      JOIN public.project p ON p.tenant_id = pc.tenant_id AND p.id = pc.project_id
     WHERE pc.tenant_id = NEW.tenant_id AND pc.control_cabinet_id = NEW.control_cabinet_id
       AND pc.project_id <> NEW.project_id AND p.status = 'open'
     LIMIT 1;
    IF other_name IS NOT NULL THEN
      RAISE EXCEPTION 'Schaltschrank ist bereits im aktiven Projekt «%»', other_name
        USING ERRCODE = '23P04', DETAIL = other_name;
    END IF;
    RETURN NEW;
  END IF;
  -- Wiedereröffnen eines Projekts: keiner seiner Schaltschränke darf in einem anderen offenen Projekt sein.
  IF NEW.status = 'open' AND OLD.status = 'closed' THEN
    FOR cabinet IN SELECT control_cabinet_id FROM public.project_control_cabinet WHERE tenant_id = NEW.tenant_id AND project_id = NEW.id LOOP
      PERFORM 1 FROM public.control_cabinet WHERE tenant_id = NEW.tenant_id AND id = cabinet FOR UPDATE;
      SELECT p.name INTO other_name
        FROM public.project_control_cabinet pc
        JOIN public.project p ON p.tenant_id = pc.tenant_id AND p.id = pc.project_id
       WHERE pc.tenant_id = NEW.tenant_id AND pc.control_cabinet_id = cabinet AND pc.project_id <> NEW.id AND p.status = 'open'
       LIMIT 1;
      IF other_name IS NOT NULL THEN
        RAISE EXCEPTION 'Schaltschrank ist bereits im aktiven Projekt «%»', other_name
          USING ERRCODE = '23P04', DETAIL = other_name;
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER project_cabinet_single_active BEFORE INSERT OR UPDATE ON project_control_cabinet
  FOR EACH ROW EXECUTE FUNCTION project_cabinet_single_active();
--> statement-breakpoint
CREATE TRIGGER project_reopen_single_active BEFORE UPDATE OF status ON project
  FOR EACH ROW EXECUTE FUNCTION project_cabinet_single_active();
--> statement-breakpoint
CREATE INDEX project_status_ix ON project (tenant_id, status);
