CREATE TABLE "pilot_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"project_id" uuid NOT NULL,
	"code" text NOT NULL,
	"created_by" uuid NOT NULL,
	"author" text NOT NULL,
	"action" jsonb NOT NULL,
	CONSTRAINT "pilot_entry_no_uq" UNIQUE("tenant_id","project_id","code","version"),
	CONSTRAINT "pilot_entry_valid_ck" CHECK ("pilot_entry"."version" > 0 and "pilot_entry"."code" ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'
      and jsonb_typeof("pilot_entry"."action")='object' and jsonb_typeof("pilot_entry"."action"->'kind') is not distinct from 'string'
      and (("pilot_entry"."version"=1)=("pilot_entry"."action"->>'kind'='start')))
);
--> statement-breakpoint
ALTER TABLE "pilot_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pilot_entry" ADD CONSTRAINT "pilot_entry_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_entry" ADD CONSTRAINT "pilot_entry_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "pilot_entry_tenant_isolation" ON "pilot_entry" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON pilot_entry FROM infralink_app;
