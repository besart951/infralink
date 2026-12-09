CREATE TABLE "field_device_lock" (
	"tenant_id" uuid NOT NULL,
	"field_device_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" varchar(64) NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "field_device_lock_pk" PRIMARY KEY("tenant_id","field_device_id")
);
--> statement-breakpoint
ALTER TABLE "field_device_lock" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "presence" (
	"connection_id" varchar(64) PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"controller_id" uuid,
	"field_device_id" uuid,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "presence" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "domain_event" ADD COLUMN "visibility" varchar(16) DEFAULT 'admins' NOT NULL;--> statement-breakpoint
ALTER TABLE "domain_event" ADD COLUMN "visibility_id" uuid;--> statement-breakpoint
ALTER TABLE "domain_event" ADD COLUMN "actor_id" uuid;--> statement-breakpoint
ALTER TABLE "field_device_lock" ADD CONSTRAINT "field_device_lock_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_device_lock" ADD CONSTRAINT "field_device_lock_device_fk" FOREIGN KEY ("tenant_id","field_device_id") REFERENCES "public"."field_device"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presence" ADD CONSTRAINT "presence_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "field_device_lock_connection_ix" ON "field_device_lock" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "presence_controller_ix" ON "presence" USING btree ("tenant_id","controller_id");--> statement-breakpoint
CREATE POLICY "field_device_lock_tenant_isolation" ON "field_device_lock" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "presence_tenant_isolation" ON "presence" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);