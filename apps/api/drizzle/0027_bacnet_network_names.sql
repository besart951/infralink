-- PR-01, KBOB 5.3.3. Bei Bestandskonflikten die Migration als Ganzes
-- abbrechen. Keine Namen, Projektangaben oder Quellzeilen offenlegen.
LOCK TABLE public.tenant, public.control_cabinet, public.sps_controller, public.bacnet_object IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
-- FA-101: Nur die Bausteine VOR gaDevice zählen zum Stamm. Gruppen und
-- IWS-Codes sind im Mandanten eindeutig. Der Schrankzusatz ist kein Baustein.
-- NULL bezeichnet einen unvollständigen, noch nicht bildbaren Namen.
CREATE FUNCTION public.sps_device_scope(scheme jsonb, grp uuid, iws uuid, plant integer)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  parts text[];
  prefix text[];
BEGIN
  IF jsonb_typeof(scheme -> 'segments') = 'array' THEN
    parts := ARRAY(SELECT jsonb_array_elements_text(scheme -> 'segments'));
  END IF;
  -- Derselbe Rückfall wie in ObjectNameRepository für ungültige Einstellungen.
  IF jsonb_typeof(scheme -> 'separator') IS DISTINCT FROM 'string'
    OR scheme ->> 'separator' = '' OR coalesce(cardinality(parts),0) = 0
    OR NOT parts <@ ARRAY['iws','buildingGroup','plant','gaDevice','deviceTag','object'] THEN
    parts := ARRAY['iws','buildingGroup','plant','gaDevice'];
  END IF;
  IF array_position(parts, 'gaDevice') IS NULL THEN RETURN NULL; END IF;
  prefix := parts[1:array_position(parts, 'gaDevice') - 1];
  IF ('iws' = ANY(prefix) AND iws IS NULL)
      OR ('buildingGroup' = ANY(prefix) AND grp IS NULL)
      OR ('plant' = ANY(prefix) AND plant = 0)
      OR prefix && ARRAY['deviceTag','object'] THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_array(
    CASE WHEN 'iws' = ANY(prefix) THEN iws END,
    CASE WHEN 'buildingGroup' = ANY(prefix) THEN grp END,
    CASE WHEN 'plant' = ANY(prefix) THEN plant END
  );
END $$;
--> statement-breakpoint
-- Der erste Buchstabe sichert auch alle darunter eindeutigen Buskennungen ab.
CREATE FUNCTION public.has_duplicate_sps_name(target uuid, scheme jsonb)
RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM (
      SELECT public.sps_device_scope(scheme, c.building_group_id, c.iws_code_id, c.first_plant) AS prefix,
             s.letter
      FROM public.control_cabinet c
      JOIN public.sps_controller s ON s.tenant_id = c.tenant_id AND s.control_cabinet_id = c.id
      WHERE c.tenant_id = target
    ) AS names
    WHERE prefix IS NOT NULL GROUP BY prefix, letter HAVING count(*) > 1
  )
$$;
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
    SELECT 1 FROM public.tenant t WHERE public.has_duplicate_sps_name(t.id, t.naming_scheme)
  ) THEN
    RAISE EXCEPTION 'PR-01: Doppelte Device Names im Bestand. Zuordnung vor Migration 0027 prüfen.';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "bacnet_object" DROP CONSTRAINT "bacnet_object_name_uq";--> statement-breakpoint
ALTER TABLE "bacnet_object" ADD CONSTRAINT "bacnet_object_name_uq" UNIQUE("tenant_id","object_name");
--> statement-breakpoint
CREATE FUNCTION public.check_sps_device_name() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  target uuid;
  scheme jsonb;
BEGIN
  IF TG_TABLE_NAME = 'tenant' THEN
    target := NEW.id;
  ELSE
    target := NEW.tenant_id;
  END IF;
  -- Zwei gleichzeitige Anlagen oder Zuordnungen im selben Mandanten prüfen
  -- nacheinander mit jeweils aktuellem Bestand (READ COMMITTED).
  PERFORM pg_advisory_xact_lock(hashtext('infralink.device-name:' || target::text));
  SELECT naming_scheme INTO scheme FROM public.tenant WHERE id = target;
  IF public.has_duplicate_sps_name(target, scheme) THEN
    RAISE EXCEPTION 'Device Name im Mandanten bereits vergeben (PR-01)'
      USING ERRCODE = '23505', CONSTRAINT = 'sps_controller_device_name_uq';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER sps_device_name_on_controller
AFTER INSERT OR UPDATE OF tenant_id, control_cabinet_id, letter ON public.sps_controller
FOR EACH ROW EXECUTE FUNCTION public.check_sps_device_name();
--> statement-breakpoint
CREATE TRIGGER sps_device_name_on_cabinet
AFTER UPDATE OF tenant_id, building_group_id, iws_code_id, first_plant ON public.control_cabinet
FOR EACH ROW WHEN (
  (NEW.tenant_id, NEW.building_group_id, NEW.iws_code_id, NEW.first_plant)
  IS DISTINCT FROM (OLD.tenant_id, OLD.building_group_id, OLD.iws_code_id, OLD.first_plant)
) EXECUTE FUNCTION public.check_sps_device_name();
--> statement-breakpoint
CREATE TRIGGER sps_device_name_on_scheme
AFTER UPDATE OF naming_scheme ON public.tenant
FOR EACH ROW WHEN (NEW.naming_scheme IS DISTINCT FROM OLD.naming_scheme)
EXECUTE FUNCTION public.check_sps_device_name();
