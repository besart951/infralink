CREATE TABLE "ede_comparison" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"delivery_version" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"author" text NOT NULL,
	"mode" text NOT NULL,
	"reference" text NOT NULL,
	"checksum" text NOT NULL,
	"extract_checksum" text NOT NULL,
	"summary" jsonb NOT NULL,
	CONSTRAINT "ede_comparison_no_uq" UNIQUE("tenant_id","controller_id","delivery_version","version"),
	CONSTRAINT "ede_comparison_valid_ck" CHECK ("ede_comparison"."version">0 and "ede_comparison"."mode" in ('local','integrator') and length(btrim("ede_comparison"."reference")) between 3 and 120 and "ede_comparison"."checksum" ~ '^[0-9a-f]{64}$' and "ede_comparison"."extract_checksum" ~ '^[0-9a-f]{64}$' and jsonb_typeof("ede_comparison"."summary")='object' and jsonb_typeof("ede_comparison"."summary"->'ok')='boolean')
);
--> statement-breakpoint
ALTER TABLE "ede_comparison" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ede_comparison" ADD CONSTRAINT "ede_comparison_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ede_comparison" ADD CONSTRAINT "ede_comparison_approval_fk" FOREIGN KEY ("tenant_id","controller_id","delivery_version") REFERENCES "public"."ede_approval"("tenant_id","controller_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "ede_comparison_tenant_isolation" ON "ede_comparison" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON ede_comparison FROM infralink_app;
