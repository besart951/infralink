ALTER TABLE "room" ADD COLUMN "number_confirmed" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
-- FA-210 #232. Bestehende Benutzereingaben bleiben bestätigt. Nur die vom
-- früheren B5-Import ungeprüft übernommenen Texte kennzeichnen. now() ist
-- wie bei den Protokolleinträgen der Startzeitpunkt derselben Transaktion.
-- Keine Feldgeräte, historischen Quellwerte oder Namen überschreiben.
UPDATE "room" r SET "number_confirmed" = false
FROM "plant" p
WHERE r."tenant_id" = p."tenant_id" AND r."plant_id" = p."id"
  AND r."version" = 1 AND r."name" = r."room_number"
  AND EXISTS (
    SELECT 1 FROM "audit_log" creation
    JOIN "audit_log" import ON import."tenant_id" = creation."tenant_id"
      AND import."at" = creation."at" AND import."actor_id" IS NOT DISTINCT FROM creation."actor_id"
      AND import."entity" = 'b5_import'
      AND import."new_values" -> 'scope' ->> 'controlCabinetId' = p."control_cabinet_id"::text
    WHERE creation."tenant_id" = r."tenant_id" AND creation."entity_id" = r."id"
      AND creation."entity" = 'room' AND creation."operation" = 'create'
      AND creation."at" = r."created_at"
  );
