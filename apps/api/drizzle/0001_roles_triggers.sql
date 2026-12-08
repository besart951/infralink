-- Rolle der Anwendung: kein Eigentümer der Tabellen und ohne BYPASSRLS, damit Row Level Security greift (FA-101).
-- Das Passwort setzt der Betrieb (siehe README); hier entsteht nur die Rolle.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'infralink_app') THEN
    CREATE ROLE infralink_app NOLOGIN NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO infralink_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO infralink_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO infralink_app;
--> statement-breakpoint
-- Audit-Log und Outbox: die Anwendung liest und fügt ein, ändert und löscht nie (FA-704).
-- Alte Outbox-Ereignisse löscht der Aufräumjob mit der Eigentümerrolle (ADR 0002: 7 Tage).
REVOKE UPDATE, DELETE ON audit_log, domain_event FROM infralink_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log ist unveränderlich' USING ERRCODE = 'insufficient_privilege';
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();
--> statement-breakpoint
-- Live-Updates: nach dem Commit erfahren alle App-Instanzen die neue Ereignisnummer (ADR 0001 Abschnitt 5).
CREATE OR REPLACE FUNCTION domain_event_notify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('domain_event', json_build_object('seq', NEW.seq, 'tenantId', NEW.tenant_id)::text);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER domain_event_after_insert AFTER INSERT ON domain_event FOR EACH ROW EXECUTE FUNCTION domain_event_notify();
--> statement-breakpoint
-- Veröffentlichte Katalogversionen sind unveränderlich (FA-403).
CREATE OR REPLACE FUNCTION catalog_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'published' THEN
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
CREATE OR REPLACE FUNCTION catalog_entry_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  version_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.catalog_version_id ELSE NEW.catalog_version_id END;
BEGIN
  IF EXISTS (SELECT 1 FROM catalog_version WHERE id = version_id AND status = 'published')
     OR (TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM catalog_version WHERE id = OLD.catalog_version_id AND status = 'published')) THEN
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
