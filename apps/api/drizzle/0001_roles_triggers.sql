-- Rollen: die Anwendung ist nicht Eigentümerin der Tabellen und hat kein BYPASSRLS, damit Row Level Security greift
-- (FA-101). Die Wartungsrolle räumt die Outbox auf und löscht Mandanten. Passwörter setzt der Betrieb (README).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infralink_app') THEN
    CREATE ROLE infralink_app NOLOGIN NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infralink_maintenance') THEN
    CREATE ROLE infralink_maintenance NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO infralink_app, infralink_maintenance;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO infralink_app;
--> statement-breakpoint
-- nextval braucht nur USAGE; SELECT auf Sequenzen würde fremde Zählerstände verraten.
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO infralink_app;
--> statement-breakpoint
-- Tabellen späterer Migrationen bekommen dieselben Rechte; Ausnahmen entzieht die jeweilige Migration.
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
-- Aufräumen der Outbox nach 7 Tagen (ADR 0002) über alle Mandanten.
GRANT SELECT, DELETE ON domain_event TO infralink_maintenance;
--> statement-breakpoint
CREATE POLICY domain_event_maintenance ON domain_event AS PERMISSIVE FOR ALL TO infralink_maintenance USING (true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log ist unveränderlich' USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();
--> statement-breakpoint
-- Live-Updates: nach dem Commit erfahren alle App-Instanzen das neue Ereignis (ADR 0001 Abschnitt 5).
-- Die Nutzlast bleibt klein (Limit 8000 Bytes); Details liest der Empfänger aus der Outbox.
CREATE OR REPLACE FUNCTION domain_event_notify() RETURNS trigger LANGUAGE plpgsql AS $$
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
-- Mandant löschen: nur die Wartungsrolle, nur über diese Funktion. Das Audit-Log bleibt erhalten (FA-704).
-- Die Funktion läuft als Eigentümerin; die Sitzungsvariable erlaubt das Löschen veröffentlichter Kataloge.
CREATE OR REPLACE FUNCTION delete_tenant(target uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM set_config('app.tenant_delete', target::text, true);
  DELETE FROM domain_event WHERE tenant_id = target;
  DELETE FROM project_control_cabinet WHERE tenant_id = target;
  DELETE FROM project WHERE tenant_id = target;
  DELETE FROM bacnet_object WHERE tenant_id = target;
  DELETE FROM field_device WHERE tenant_id = target;
  DELETE FROM mstp_device WHERE tenant_id = target;
  DELETE FROM controller_plant WHERE tenant_id = target;
  DELETE FROM sps_controller WHERE tenant_id = target;
  DELETE FROM room WHERE tenant_id = target;
  DELETE FROM plant WHERE tenant_id = target;
  DELETE FROM control_cabinet WHERE tenant_id = target;
  DELETE FROM building_group_iws_code WHERE tenant_id = target;
  DELETE FROM iws_code WHERE tenant_id = target;
  DELETE FROM building_group WHERE tenant_id = target;
  DELETE FROM catalog_version WHERE tenant_id = target;
  DELETE FROM tenant WHERE id = target;
  PERFORM set_config('app.tenant_delete', '', true);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION delete_tenant(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION delete_tenant(uuid) TO infralink_maintenance;
--> statement-breakpoint
-- Wahr, solange delete_tenant genau diesen Mandanten löscht; die Anwendung kann die Variable zwar setzen,
-- läuft aber nie als Eigentümerin.
CREATE OR REPLACE FUNCTION catalog_tenant_deleting(tenant uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT current_user <> 'infralink_app'
     AND coalesce(current_setting('app.tenant_delete', true), '') = tenant::text;
$$;
--> statement-breakpoint
-- Veröffentlichte Katalogversionen sind unveränderlich (FA-403).
CREATE OR REPLACE FUNCTION catalog_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'published' AND NOT catalog_tenant_deleting(OLD.tenant_id) THEN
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
CREATE OR REPLACE FUNCTION catalog_version_locked_for(version_id uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  current_status text;
BEGIN
  SELECT status INTO current_status FROM catalog_version WHERE id = version_id FOR SHARE;
  RETURN current_status = 'published';
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION catalog_entry_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  row_tenant uuid := CASE WHEN TG_OP = 'INSERT' THEN NEW.tenant_id ELSE OLD.tenant_id END;
BEGIN
  IF catalog_tenant_deleting(row_tenant) THEN
    RETURN OLD;
  END IF;
  IF (TG_OP <> 'DELETE' AND catalog_version_locked_for(NEW.catalog_version_id))
     OR (TG_OP <> 'INSERT' AND catalog_version_locked_for(OLD.catalog_version_id)) THEN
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
