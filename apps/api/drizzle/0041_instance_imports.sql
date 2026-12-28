CREATE TABLE "instance_import" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"device_instance" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"author" text NOT NULL,
	"kind" text NOT NULL,
	"revision" text NOT NULL,
	"checksum" text NOT NULL,
	"assignments" jsonb NOT NULL,
	CONSTRAINT "instance_import_version_uq" UNIQUE("tenant_id","controller_id","version"),
	CONSTRAINT "instance_import_valid_ck" CHECK ("instance_import"."version" > 0 and "instance_import"."device_instance" between 0 and 4194302 and "instance_import"."kind" in ('sps','engineering') and "instance_import"."checksum" ~ '^[0-9a-f]{64}$' and length(btrim("instance_import"."revision")) between 1 and 160 and jsonb_typeof("instance_import"."assignments") = 'array' and jsonb_array_length("instance_import"."assignments") > 0)
);
--> statement-breakpoint
ALTER TABLE "instance_import" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "instance_import" ADD CONSTRAINT "instance_import_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "instance_import" ADD CONSTRAINT "instance_import_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "instance_import_tenant_isolation" ON "instance_import" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON instance_import FROM infralink_app;
