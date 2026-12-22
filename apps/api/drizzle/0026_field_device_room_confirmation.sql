ALTER TABLE "field_device" ADD COLUMN "room_number_confirmed" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
-- FA-210, PR-16 #241. Vor 0024 verteilte der B5-Import den ersten
-- Gerätetext eines Raums auch auf dessen Geräte. Die drei Audit-Einträge
-- derselben Transaktion belegen die Herkunft. Unveränderte Geräte bleiben
-- einzeln prüfbar, auch wenn der Raum inzwischen schon bestätigt wurde.
-- FA-708: Alte Entwürfe verwerfen, ohne den B5-Bearbeitungsstempel zu ändern.
WITH marked AS (
UPDATE "field_device" d SET "room_number_confirmed" = false, "version" = d.version + 1
FROM "room" r
JOIN "plant" p ON p.tenant_id = r.tenant_id AND p.id = r.plant_id
JOIN audit_log creation ON creation.tenant_id = r.tenant_id
  AND creation.entity = 'room' AND creation.entity_id = r.id
  AND creation.operation = 'create' AND creation."at" = r.created_at
JOIN audit_log import ON import.tenant_id = p.tenant_id
  AND import.entity = 'b5_import' AND import.operation = 'bulk-update'
  AND import."at" = creation."at" AND import.actor_id IS NOT DISTINCT FROM creation.actor_id
  AND import.new_values -> 'scope' ->> 'controlCabinetId' = p.control_cabinet_id::text
WHERE d.tenant_id = r.tenant_id AND d.plant_id = r.plant_id
  AND d.system_part = r.kind || lpad(r.index::text, 2, '0')
  AND d.version = 1 AND d.room_number_confirmed AND d.created_at = r.created_at
  AND NOT (creation.new_values ? 'numberConfirmed')
  AND creation.new_values ->> 'roomNumber' = d.room_number
  AND creation.new_values ->> 'name' = d.room_number
  AND EXISTS (
    SELECT 1 FROM audit_log device
    WHERE device.tenant_id = d.tenant_id AND device.entity_id = d.id
      AND device.entity = 'field_device' AND device.operation = 'create'
      AND device."at" = d.created_at AND device.actor_id IS NOT DISTINCT FROM creation.actor_id
  )
RETURNING d.tenant_id, d.id, d.controller_id, d.room_number, p.control_cabinet_id
), logged AS (
  INSERT INTO audit_log (tenant_id, entity, entity_id, operation, old_values, new_values)
  SELECT tenant_id, 'field_device', id, 'update',
    jsonb_build_object('controllerId', controller_id, 'roomNumber', room_number, 'roomNumberConfirmed', true),
    jsonb_build_object('controllerId', controller_id, 'roomNumber', room_number, 'roomNumberConfirmed', false, 'migration', '0026')
  FROM marked
)
-- FA-704, FA-707: ein Ereignis je sichtbarem Geltungsbereich, ohne Raumtexte.
INSERT INTO domain_event (tenant_id, visibility, visibility_id, entity, operation, scope, changed_fields)
SELECT DISTINCT tenant_id, 'cabinet', control_cabinet_id, 'field_device', 'bulk-update',
  jsonb_build_object('controlCabinetId', control_cabinet_id), ARRAY['roomNumber', 'roomNumberConfirmed']
FROM marked;
