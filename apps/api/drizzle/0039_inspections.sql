-- Der Fremdschlüssel auf die Übergabe benötigt zuerst den zusammengesetzten Schlüssel.
ALTER TABLE "sps_handover" ADD CONSTRAINT "sps_handover_source_uq" UNIQUE("tenant_id","controller_id","id");--> statement-breakpoint
CREATE TABLE "inspection_round" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"handover_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"author" text NOT NULL,
	"answers" jsonb NOT NULL,
	CONSTRAINT "inspection_round_tenant_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "inspection_round_version_uq" UNIQUE("tenant_id","controller_id","handover_id","version"),
	CONSTRAINT "inspection_round_items_ck" CHECK ("inspection_round"."version">0 and jsonb_typeof("inspection_round"."answers")='array' and jsonb_array_length("inspection_round"."answers") between 1 and 30)
);
--> statement-breakpoint
ALTER TABLE "inspection_round" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inspection_photo" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"round_id" uuid NOT NULL,
	"content" "bytea" NOT NULL,
	CONSTRAINT "inspection_photo_length_ck" CHECK ("inspection_photo"."version"=1 and octet_length("inspection_photo"."content") between 1 and 1048576)
);
--> statement-breakpoint
ALTER TABLE "inspection_photo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inspection_round" ADD CONSTRAINT "inspection_round_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inspection_round" ADD CONSTRAINT "inspection_round_source_fk" FOREIGN KEY ("tenant_id","controller_id","handover_id") REFERENCES "public"."sps_handover"("tenant_id","controller_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inspection_photo" ADD CONSTRAINT "inspection_photo_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inspection_photo" ADD CONSTRAINT "inspection_photo_round_fk" FOREIGN KEY ("tenant_id","round_id") REFERENCES "public"."inspection_round"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inspection_photo_round_idx" ON "inspection_photo" USING btree ("tenant_id","round_id");--> statement-breakpoint
CREATE POLICY "inspection_round_tenant_isolation" ON "inspection_round" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "inspection_photo_tenant_isolation" ON "inspection_photo" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON inspection_round, inspection_photo FROM infralink_app;
