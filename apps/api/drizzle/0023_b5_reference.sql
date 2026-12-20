CREATE TABLE "b5_reference" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"ga_device" text NOT NULL,
	"source" jsonb NOT NULL,
	CONSTRAINT "b5_reference_sheet_uq" UNIQUE("tenant_id","controller_id","ga_device")
);
--> statement-breakpoint
ALTER TABLE "b5_reference" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "b5_reference" ADD CONSTRAINT "b5_reference_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b5_reference" ADD CONSTRAINT "b5_reference_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "b5_reference_tenant_isolation" ON "b5_reference" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);