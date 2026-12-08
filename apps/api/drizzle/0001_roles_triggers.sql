-- Rollen: die Anwendung ist nicht Eigentümerin der Tabellen und hat kein BYPASSRLS, damit Row Level Security greift
-- (FA-101). Die Wartungsrolle räumt die Outbox auf und löscht Mandanten. Passwörter setzt der Betrieb (README).
-- Alle Funktionen haben einen festen search_path und sprechen Tabellen mit Schema an: sonst könnte eine temporäre
-- Tabelle gleichen Namens (pg_temp wird sonst zuerst durchsucht) die Prüfungen täuschen.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infralink_app') THEN
    CREATE ROLE infralink_app NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infralink_maintenance') THEN
    CREATE ROLE infralink_maintenance NOLOGIN NOBYPASSRLS;
  END IF;
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$$;
--> statement-breakpoint
-- Eine vergessene offene Transaktion hält sonst das Nachholen der Outbox und Sperren auf.
ALTER ROLE infralink_app SET idle_in_transaction_session_timeout = '60s';
--> statement-breakpoint
ALTER ROLE infralink_app SET statement_timeout = '30s';
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO infralink_app, infralink_maintenance;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO infralink_app;
--> statement-breakpoint
-- nextval braucht nur USAGE; SELECT auf Sequenzen würde fremde Zählerstände verraten.
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO infralink_app;
--> statement-breakpoint
-- Gilt für Tabellen, die spätere Migrationen mit derselben Eigentümerrolle anlegen. Ausnahmen entzieht die jeweilige
-- Migration; ein Metatest vergleicht die Rechte jeder Tabelle mit einer Liste.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO infralink_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO infralink_app;
--> statement-breakpoint
-- Mandanten legt nur der Betrieb an und löscht nur die Wartungsrolle (delete_tenant).
REVOKE INSERT, DELETE ON tenant FROM infralink_app;
--> statement-breakpoint
-- Audit-Log und Outbox: die Anwendung liest und fügt ein, ändert und löscht nie (FA-704).
REVOKE UPDATE, DELETE ON audit_log, domain_event FROM infralink_app;
--> statement-breakpoint
-- Ereignis gehört zu einem Projekt desselben Mandanten; ein gelöschtes Projekt lässt das Ereignis stehen.
ALTER TABLE domain_event ADD CONSTRAINT domain_event_project_fk FOREIGN KEY (tenant_id, project_id)
  REFERENCES project (tenant_id, id) ON DELETE SET NULL (project_id);
--> statement-breakpoint
CREATE INDEX domain_event_project_ix ON domain_event (project_id);
--> statement-breakpoint
-- Stand der Outbox-Aufräumung: bis hierhin sind Ereignisse gelöscht. Wer ältere nachholen will, lädt neu (FA-707).
CREATE TABLE outbox_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  pruned_through bigint NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT INTO outbox_state DEFAULT VALUES;
--> statement-breakpoint
ALTER TABLE outbox_state ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY outbox_state_read ON outbox_state AS PERMISSIVE FOR SELECT TO infralink_app USING (true);
--> statement-breakpoint
REVOKE ALL ON outbox_state FROM infralink_app;
--> statement-breakpoint
GRANT SELECT ON outbox_state TO infralink_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'audit_log ist unveränderlich' USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();
--> statement-breakpoint
-- Der Zeitpunkt kommt von der Datenbank; die Anwendung kann nicht rückdatieren.
CREATE OR REPLACE FUNCTION audit_log_stamp() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  NEW.at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_stamp BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_stamp();
--> statement-breakpoint
-- Live-Updates: nach dem Commit erfahren alle App-Instanzen das neue Ereignis (ADR 0001 Abschnitt 5).
-- Die Nutzlast bleibt klein (Limit 8000 Bytes); Details liest der Empfänger aus der Outbox.
CREATE OR REPLACE FUNCTION domain_event_notify() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM pg_notify('domain_event', json_build_object(
    'seq', NEW.seq, 'tenantId', NEW.tenant_id, 'projectId', NEW.project_id, 'entity', NEW.entity
  )::text);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER domain_event_after_insert AFTER INSERT ON domain_event FOR EACH ROW EXECUTE FUNCTION domain_event_notify();
--> statement-breakpoint
-- Outbox aufräumen (ADR 0002: 7 Tage), nur die Wartungsrolle. Merkt sich, bis wohin gelöscht wurde.
CREATE OR REPLACE FUNCTION prune_domain_events(retention interval DEFAULT interval '7 days') RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  last_seq bigint;
  deleted bigint;
BEGIN
  WITH gone AS (
    DELETE FROM public.domain_event WHERE created_at < now() - retention RETURNING seq
  )
  SELECT max(seq), count(*) INTO last_seq, deleted FROM gone;
  IF last_seq IS NOT NULL THEN
    UPDATE public.outbox_state SET pruned_through = greatest(pruned_through, last_seq);
  END IF;
  RETURN deleted;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION prune_domain_events(interval) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION prune_domain_events(interval) TO infralink_maintenance;
--> statement-breakpoint
-- Mandant löschen: nur die Wartungsrolle, nur über diese Funktion. Das Audit-Log bleibt erhalten (FA-704).
-- Die Funktion läuft als Eigentümerin; die Sitzungsvariable erlaubt das Löschen veröffentlichter Kataloge.
CREATE OR REPLACE FUNCTION delete_tenant(target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM set_config('app.tenant_delete', target::text, true);
  DELETE FROM public.domain_event WHERE tenant_id = target;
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
  DELETE FROM public.catalog_version WHERE tenant_id = target;
  DELETE FROM public.tenant WHERE id = target;
  PERFORM set_config('app.tenant_delete', '', true);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION delete_tenant(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION delete_tenant(uuid) TO infralink_maintenance;
--> statement-breakpoint
-- Wahr nur innerhalb von delete_tenant: die Variable allein genügt nicht, es muss auch die Eigentümerin der
-- Funktion handeln. Eine Login-Rolle, die bloss Mitglied von infralink_app ist, besteht diese Prüfung nicht.
CREATE OR REPLACE FUNCTION catalog_tenant_deleting(tenant uuid) RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(current_setting('app.tenant_delete', true), '') = tenant::text
     AND current_user = (SELECT pg_get_userbyid(proowner) FROM pg_catalog.pg_proc
                          WHERE oid = 'public.delete_tenant(uuid)'::regprocedure);
$$;
--> statement-breakpoint
-- Veröffentlichte Katalogversionen sind unveränderlich (FA-403).
CREATE OR REPLACE FUNCTION catalog_version_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.status = 'published' AND NOT public.catalog_tenant_deleting(OLD.tenant_id) THEN
    RAISE EXCEPTION 'Katalogversion % ist veröffentlicht und unveränderlich', OLD.number USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER catalog_version_locked BEFORE UPDATE OR DELETE ON catalog_version FOR EACH ROW EXECUTE FUNCTION catalog_version_immutable();
--> statement-breakpoint
-- Einträge prüfen den Status ihrer Version mit FOR SHARE: eine gleichzeitige Veröffentlichung wartet, bis die
-- Änderung am Eintrag committet ist, und kann ihn danach nicht mehr verändert vorfinden.
CREATE OR REPLACE FUNCTION catalog_version_locked_for(version_id uuid) RETURNS boolean LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  current_status text;
BEGIN
  SELECT status INTO current_status FROM public.catalog_version WHERE id = version_id FOR SHARE;
  RETURN current_status = 'published';
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION catalog_entry_immutable() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  row_tenant uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.tenant_id ELSE OLD.tenant_id END;
BEGIN
  IF TG_OP = 'DELETE' AND public.catalog_tenant_deleting(row_tenant) THEN
    RETURN OLD;
  END IF;
  IF (TG_OP <> 'DELETE' AND public.catalog_version_locked_for(NEW.catalog_version_id))
     OR (TG_OP <> 'INSERT' AND public.catalog_version_locked_for(OLD.catalog_version_id)) THEN
    RAISE EXCEPTION 'Einträge veröffentlichter Katalogversionen sind unveränderlich' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER object_data_template_locked BEFORE INSERT OR UPDATE OR DELETE ON object_data_template FOR EACH ROW EXECUTE FUNCTION catalog_entry_immutable();
--> statement-breakpoint
CREATE TRIGGER state_text_locked BEFORE INSERT OR UPDATE OR DELETE ON state_text FOR EACH ROW EXECUTE FUNCTION catalog_entry_immutable();
--> statement-breakpoint
CREATE TRIGGER notification_class_locked BEFORE INSERT OR UPDATE OR DELETE ON notification_class FOR EACH ROW EXECUTE FUNCTION catalog_entry_immutable();
--> statement-breakpoint
CREATE TRIGGER plant_code_range_locked BEFORE INSERT OR UPDATE OR DELETE ON plant_code_range FOR EACH ROW EXECUTE FUNCTION catalog_entry_immutable();
--> statement-breakpoint
CREATE TRIGGER b4_combination_locked BEFORE INSERT OR UPDATE OR DELETE ON b4_combination FOR EACH ROW EXECUTE FUNCTION catalog_entry_immutable();
