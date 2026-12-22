ALTER TABLE "field_device" ADD COLUMN "room_number_confirmed" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
-- FA-210, PR-16 #241. Vor 0024 verteilte der B5-Import den ersten
-- Gerätetext eines Raums auch auf dessen Geräte. Die drei Audit-Einträge
-- derselben Transaktion belegen die Herkunft. Unveränderte Geräte bleiben
-- einzeln prüfbar, auch wenn der Raum inzwischen schon bestätigt wurde.
UPDATE "field_device" d SET "room_number_confirmed" = false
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
  AND d.version = 1 AND d.created_at = r.created_at
  AND NOT (creation.new_values ? 'numberConfirmed')
  AND creation.new_values ->> 'roomNumber' = d.room_number
  AND creation.new_values ->> 'name' = d.room_number
  AND EXISTS (
    SELECT 1 FROM audit_log device
    WHERE device.tenant_id = d.tenant_id AND device.entity_id = d.id
      AND device.entity = 'field_device' AND device.operation = 'create'
      AND device."at" = d.created_at AND device.actor_id IS NOT DISTINCT FROM creation.actor_id
  );
