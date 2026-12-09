CREATE INDEX "audit_log_object_device_ix" ON "audit_log" USING btree ("tenant_id",("old_values" ->> 'fieldDeviceId')) WHERE "audit_log"."entity" = 'bacnet_object';--> statement-breakpoint
CREATE INDEX "audit_log_device_controller_ix" ON "audit_log" USING btree ("tenant_id",coalesce("new_values" ->> 'controllerId', "old_values" ->> 'controllerId')) WHERE "audit_log"."entity" = 'field_device';--> statement-breakpoint
CREATE INDEX "audit_log_scope_controller_ix" ON "audit_log" USING btree ("tenant_id",("new_values" -> 'scope' ->> 'controllerId')) WHERE "audit_log"."entity_id" is null;--> statement-breakpoint
-- Revisionen sind unveränderlich (Pflichtenheft 2.4, FA-703); das Löschen eines Controllers entfernt sie per Fremdschlüssel.
REVOKE UPDATE, DELETE ON controller_revision FROM infralink_app;
