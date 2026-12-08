-- FA-304 ohne Lücke bei gleichzeitigen Änderungen (Review M5): Eine Zuweisung sperrt die Projektzeile, damit
-- «Projekt wieder eröffnen» und «Schaltschrank zuweisen» nacheinander geprüft werden.
CREATE OR REPLACE FUNCTION project_cabinet_single_active() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  other_name text;
  cabinet uuid;
  project_status text;
BEGIN
  IF TG_TABLE_NAME = 'project_control_cabinet' THEN
    -- Projektzeile sperren: ein gleichzeitiges Wiedereröffnen wartet, bis diese Zuweisung sichtbar ist (und umgekehrt).
    SELECT status INTO project_status FROM public.project WHERE tenant_id = NEW.tenant_id AND id = NEW.project_id FOR SHARE;
    PERFORM 1 FROM public.control_cabinet WHERE tenant_id = NEW.tenant_id AND id = NEW.control_cabinet_id FOR UPDATE;
    IF project_status IS DISTINCT FROM 'open' THEN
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
