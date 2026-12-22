-- PR-01, KBOB 5.3.3. Bei Bestandskonflikten die Migration als Ganzes
-- abbrechen. Keine Namen, Projektangaben oder Quellzeilen offenlegen.
LOCK TABLE public.control_cabinet, public.sps_controller, public.bacnet_object IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.bacnet_object
    GROUP BY tenant_id, object_name HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'PR-01: Doppelte Object Names im Bestand. Zuordnung vor Migration 0027 prüfen.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.control_cabinet c
    JOIN public.sps_controller s ON s.tenant_id = c.tenant_id AND s.control_cabinet_id = c.id
    WHERE c.iws_code_id IS NOT NULL AND c.first_plant <> 0
    GROUP BY c.tenant_id, c.building_group_id, c.iws_code_id, c.first_plant, s.letter
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'PR-01: Doppelte Device Names im Bestand. Zuordnung vor Migration 0027 prüfen.';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "bacnet_object" DROP CONSTRAINT "bacnet_object_name_uq";--> statement-breakpoint
ALTER TABLE "bacnet_object" ADD CONSTRAINT "bacnet_object_name_uq" UNIQUE("tenant_id","object_name");
--> statement-breakpoint
-- Der FZAG-Device-Name enthält die erste Anlage, aber keinen Schrankzusatz.
-- IWS und Gruppe sind im Mandanten jeweils eindeutig. Die SPS-Kennung als
-- erster Buchstabe sichert auch die darunter eindeutigen Buskennungen ab.
CREATE FUNCTION check_sps_device_name() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  cabinet public.control_cabinet%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME = 'control_cabinet' THEN
    cabinet := NEW;
  ELSE
    -- Die Zuordnung darf zwischen Lesen und Prüfen nicht geändert werden.
    SELECT * INTO cabinet FROM public.control_cabinet
      WHERE tenant_id = NEW.tenant_id AND id = NEW.control_cabinet_id FOR SHARE;
  END IF;
  IF cabinet.iws_code_id IS NULL OR cabinet.first_plant = 0 THEN
    RETURN NEW;
  END IF;
  -- Zwei gleichzeitige Anlagen oder Zuordnungen im selben Mandanten prüfen
  -- nacheinander mit jeweils aktuellem Bestand (READ COMMITTED).
  PERFORM pg_advisory_xact_lock(hashtext('infralink.device-name:' || cabinet.tenant_id::text));
  IF EXISTS (
    SELECT 1 FROM public.sps_controller own
    JOIN public.control_cabinet c ON c.tenant_id = own.tenant_id
      AND c.building_group_id = cabinet.building_group_id
      AND c.first_plant = cabinet.first_plant AND c.iws_code_id = cabinet.iws_code_id
      AND c.id <> cabinet.id
    JOIN public.sps_controller other ON other.tenant_id = c.tenant_id
      AND other.control_cabinet_id = c.id AND other.letter = own.letter
    WHERE own.tenant_id = cabinet.tenant_id AND own.control_cabinet_id = cabinet.id
  ) THEN
    RAISE EXCEPTION 'Device Name im Mandanten bereits vergeben (PR-01)'
      USING ERRCODE = '23505', CONSTRAINT = 'sps_controller_device_name_uq';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sps_device_name_on_controller
AFTER INSERT OR UPDATE OF tenant_id, control_cabinet_id, letter ON public.sps_controller
FOR EACH ROW EXECUTE FUNCTION check_sps_device_name();
--> statement-breakpoint
CREATE TRIGGER sps_device_name_on_cabinet
AFTER UPDATE OF tenant_id, building_group_id, iws_code_id, first_plant ON public.control_cabinet
FOR EACH ROW WHEN (
  (NEW.tenant_id, NEW.building_group_id, NEW.iws_code_id, NEW.first_plant)
  IS DISTINCT FROM (OLD.tenant_id, OLD.building_group_id, OLD.iws_code_id, OLD.first_plant)
) EXECUTE FUNCTION check_sps_device_name();
