ALTER TABLE "plant" ADD COLUMN "from_plant_database" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- FA-202 #234. Eine bestätigte Nummer allein beweist keine Herkunft.
-- Der Sammelimport schreibt für alle übernommenen Anlagen und sein
-- Protokoll denselben Transaktionszeitpunkt (now()). Frühere Übernahmen
-- mit späterer lokaler Bearbeitung erkennt man am Übergang zwischen
-- zwei protokollierten Einzelständen. Texte und Versionen bleiben gleich.
WITH imports AS (
  SELECT tenant_id, "at" FROM audit_log
  WHERE entity = 'control_cabinet' AND operation = 'bulk-update'
    AND new_values -> 'scope' ->> 'import' = 'plant-database'
), history AS (
  SELECT tenant_id, entity_id, "at", old_values,
         lag("at") OVER by_plant AS previous_at,
         lag(new_values) OVER by_plant AS previous_values
  FROM audit_log
  WHERE entity = 'plant' AND entity_id IS NOT NULL
  WINDOW by_plant AS (PARTITION BY tenant_id, entity_id ORDER BY "at", id)
)
UPDATE plant p SET from_plant_database = true
WHERE EXISTS (
  SELECT 1 FROM imports i WHERE i.tenant_id = p.tenant_id AND (
    i."at" IN (p.created_at, p.updated_at)
    OR (i."at" BETWEEN p.created_at AND p.updated_at AND p.import_remark IS NOT NULL)
    OR EXISTS (
      SELECT 1 FROM history h
      WHERE h.tenant_id = p.tenant_id AND h.entity_id = p.id
        AND i."at" BETWEEN h.previous_at AND h."at"
        AND (h.previous_values -> 'name', h.previous_values -> 'roomNumber', h.previous_values -> 'numberStatus')
          IS DISTINCT FROM (h.old_values -> 'name', h.old_values -> 'roomNumber', h.old_values -> 'numberStatus')
    )
  )
);
