ALTER TABLE "plant" DROP CONSTRAINT "plant_code_uq";--> statement-breakpoint
ALTER TABLE "control_cabinet" DROP CONSTRAINT "control_cabinet_first_plant_ck";--> statement-breakpoint
CREATE UNIQUE INDEX "plant_code_uq" ON "plant" USING btree ("tenant_id","building_group_id","code") WHERE "plant"."code" <> 6500;--> statement-breakpoint
CREATE UNIQUE INDEX "plant_media_code_uq" ON "plant" USING btree ("tenant_id","control_cabinet_id","code") WHERE "plant"."code" = 6500;--> statement-breakpoint
ALTER TABLE "control_cabinet" ADD CONSTRAINT "control_cabinet_first_plant_ck" CHECK ("control_cabinet"."first_plant" between 1000 and 9999 or "control_cabinet"."first_plant" = 0);