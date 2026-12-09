CREATE TABLE "comment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"field_device_id" uuid,
	"bacnet_object_id" uuid,
	"target_name" text NOT NULL,
	"author_id" uuid NOT NULL,
	"text" text NOT NULL,
	"status" varchar(8) DEFAULT 'open' NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "comment_status_ck" CHECK ("comment"."status" in ('open', 'done')),
	CONSTRAINT "comment_text_ck" CHECK (length("comment"."text") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "comment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "controller_revision" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"status" varchar(24) NOT NULL,
	"created_by" uuid,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "controller_revision_number_uq" UNIQUE("tenant_id","controller_id","number")
);
--> statement-breakpoint
ALTER TABLE "controller_revision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "deviation_confirmation" (
	"tenant_id" uuid NOT NULL,
	"bacnet_object_id" uuid NOT NULL,
	"field" varchar(32) NOT NULL,
	"value" text NOT NULL,
	"confirmed_by" uuid NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deviation_confirmation_pk" PRIMARY KEY("tenant_id","bacnet_object_id","field")
);
--> statement-breakpoint
ALTER TABLE "deviation_confirmation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comment" ADD CONSTRAINT "comment_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "controller_revision" ADD CONSTRAINT "controller_revision_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "controller_revision" ADD CONSTRAINT "controller_revision_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deviation_confirmation" ADD CONSTRAINT "deviation_confirmation_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bacnet_object" ADD CONSTRAINT "bacnet_object_tenant_key" UNIQUE("tenant_id","id");--> statement-breakpoint
ALTER TABLE "deviation_confirmation" ADD CONSTRAINT "deviation_confirmation_object_fk" FOREIGN KEY ("tenant_id","bacnet_object_id") REFERENCES "public"."bacnet_object"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comment_controller_ix" ON "comment" USING btree ("tenant_id","controller_id","status");--> statement-breakpoint
CREATE POLICY "comment_tenant_isolation" ON "comment" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "controller_revision_tenant_isolation" ON "controller_revision" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "deviation_confirmation_tenant_isolation" ON "deviation_confirmation" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);