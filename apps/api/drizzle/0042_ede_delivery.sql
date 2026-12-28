CREATE TABLE "ede_approval" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"author" text NOT NULL,
	CONSTRAINT "ede_approval_no_uq" UNIQUE("tenant_id","controller_id","version")
);
--> statement-breakpoint
ALTER TABLE "ede_approval" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ede_delivery" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"author" text NOT NULL,
	"revision_number" integer,
	"manifest" jsonb NOT NULL,
	"assignments" jsonb NOT NULL,
	"archive" "bytea" NOT NULL,
	"checksum" text NOT NULL,
	CONSTRAINT "ede_delivery_no_uq" UNIQUE("tenant_id","controller_id","version"),
	CONSTRAINT "ede_delivery_complete_ck" CHECK ("ede_delivery"."version">0 and "ede_delivery"."checksum" ~ '^[0-9a-f]{64}$' and octet_length("ede_delivery"."archive")>0 and jsonb_typeof("ede_delivery"."assignments")='array' and jsonb_array_length("ede_delivery"."assignments")>0 and jsonb_array_length("ede_delivery"."assignments")=("ede_delivery"."manifest"->>'count')::integer and jsonb_array_length("ede_delivery"."manifest"->'files')=4)
);
--> statement-breakpoint
ALTER TABLE "ede_delivery" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ede_approval" ADD CONSTRAINT "ede_approval_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ede_approval" ADD CONSTRAINT "ede_approval_delivery_fk" FOREIGN KEY ("tenant_id","controller_id","version") REFERENCES "public"."ede_delivery"("tenant_id","controller_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ede_delivery" ADD CONSTRAINT "ede_delivery_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ede_delivery" ADD CONSTRAINT "ede_delivery_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ede_delivery" ADD CONSTRAINT "ede_delivery_revision_fk" FOREIGN KEY ("tenant_id","controller_id","revision_number") REFERENCES "public"."controller_revision"("tenant_id","controller_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "ede_approval_tenant_isolation" ON "ede_approval" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "ede_delivery_tenant_isolation" ON "ede_delivery" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON ede_delivery, ede_approval FROM infralink_app;
