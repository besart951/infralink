CREATE TABLE "acceptance_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"handover_id" uuid NOT NULL,
	"revision_number" integer,
	"created_by" uuid NOT NULL,
	"author" text NOT NULL,
	"record" jsonb NOT NULL,
	CONSTRAINT "acceptance_entry_version_uq" UNIQUE("tenant_id","controller_id","version"),
	CONSTRAINT "acceptance_entry_revision_uq" UNIQUE("tenant_id","controller_id","revision_number"),
	CONSTRAINT "acceptance_entry_record_ck" CHECK ("acceptance_entry"."version">0 and jsonb_typeof("acceptance_entry"."record")='object' and jsonb_typeof("acceptance_entry"."record"->'kind') is not distinct from 'string' and (("acceptance_entry"."record"->>'kind' in ('criteria','defect') and "acceptance_entry"."revision_number" is null) or ("acceptance_entry"."record"->>'kind'='receipt' and "acceptance_entry"."revision_number" is not null and ("acceptance_entry"."record"->>'revision') is not distinct from "acceptance_entry"."revision_number"::text)))
);
--> statement-breakpoint
ALTER TABLE "acceptance_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "acceptance_entry" ADD CONSTRAINT "acceptance_entry_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acceptance_entry" ADD CONSTRAINT "acceptance_entry_handover_fk" FOREIGN KEY ("tenant_id","controller_id","handover_id") REFERENCES "public"."sps_handover"("tenant_id","controller_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "acceptance_entry" ADD CONSTRAINT "acceptance_entry_revision_fk" FOREIGN KEY ("tenant_id","controller_id","revision_number") REFERENCES "public"."controller_revision"("tenant_id","controller_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "acceptance_entry_tenant_isolation" ON "acceptance_entry" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON acceptance_entry FROM infralink_app;
