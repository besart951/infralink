CREATE TABLE "price_book" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"definition" jsonb NOT NULL,
	CONSTRAINT "price_book_version_uq" UNIQUE("tenant_id","company_id","version"),
	CONSTRAINT "price_book_owner_uq" UNIQUE("tenant_id","company_id","id"),
	CONSTRAINT "price_book_version_ck" CHECK ("price_book"."version">0)
);
--> statement-breakpoint
ALTER TABLE "price_book" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cost_estimate" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"project_name" text NOT NULL,
	"name" text NOT NULL,
	"price_book_id" uuid,
	"material_report_id" uuid,
	"input" jsonb NOT NULL,
	"counts" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	CONSTRAINT "cost_estimate_version_uq" UNIQUE("tenant_id","company_id","project_id","version"),
	CONSTRAINT "cost_estimate_owner_uq" UNIQUE("tenant_id","company_id","project_id","id"),
	CONSTRAINT "cost_estimate_version_ck" CHECK ("cost_estimate"."version">0)
);
--> statement-breakpoint
ALTER TABLE "cost_estimate" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "customer_offer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"company_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"estimate_id" uuid NOT NULL,
	"title" text NOT NULL,
	"project_name" text NOT NULL,
	"company_name" text NOT NULL,
	"document" jsonb NOT NULL,
	"supplement" jsonb,
	CONSTRAINT "customer_offer_version_uq" UNIQUE("tenant_id","company_id","project_id","version"),
	CONSTRAINT "customer_offer_estimate_uq" UNIQUE("tenant_id","company_id","project_id","estimate_id"),
	CONSTRAINT "customer_offer_version_ck" CHECK ("customer_offer"."version">0)
);
--> statement-breakpoint
ALTER TABLE "customer_offer" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "price_book" ADD CONSTRAINT "price_book_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_book" ADD CONSTRAINT "price_book_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."company"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_estimate" ADD CONSTRAINT "cost_estimate_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_estimate" ADD CONSTRAINT "cost_estimate_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."company"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_estimate" ADD CONSTRAINT "cost_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_estimate" ADD CONSTRAINT "cost_price_fk" FOREIGN KEY ("tenant_id","company_id","price_book_id") REFERENCES "public"."price_book"("tenant_id","company_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_estimate" ADD CONSTRAINT "cost_material_fk" FOREIGN KEY ("tenant_id","project_id","material_report_id") REFERENCES "public"."material_report"("tenant_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offer" ADD CONSTRAINT "customer_offer_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offer" ADD CONSTRAINT "customer_offer_company_fk" FOREIGN KEY ("tenant_id","company_id") REFERENCES "public"."company"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_offer" ADD CONSTRAINT "offer_source_fk" FOREIGN KEY ("tenant_id","company_id","project_id","estimate_id") REFERENCES "public"."cost_estimate"("tenant_id","company_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "price_book_tenant_isolation" ON "price_book" AS PERMISSIVE FOR ALL TO public USING (tenant_id=nullif(current_setting('app.tenant_id', true), '')::uuid and company_id=nullif(current_setting('app.cost_company',true),'')::uuid) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id', true), '')::uuid and company_id=nullif(current_setting('app.cost_company',true),'')::uuid);--> statement-breakpoint
CREATE POLICY "cost_estimate_tenant_isolation" ON "cost_estimate" AS PERMISSIVE FOR ALL TO public USING (tenant_id=nullif(current_setting('app.tenant_id', true), '')::uuid and company_id=nullif(current_setting('app.cost_company',true),'')::uuid) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id', true), '')::uuid and company_id=nullif(current_setting('app.cost_company',true),'')::uuid);--> statement-breakpoint
CREATE POLICY "customer_offer_tenant_isolation" ON "customer_offer" AS PERMISSIVE FOR ALL TO public USING (tenant_id=nullif(current_setting('app.tenant_id', true), '')::uuid and (company_id=nullif(current_setting('app.cost_company',true),'')::uuid or current_setting('app.cost_customer',true)='yes')) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id', true), '')::uuid and company_id=nullif(current_setting('app.cost_company',true),'')::uuid);
--> statement-breakpoint
REVOKE UPDATE, DELETE ON price_book, cost_estimate, customer_offer FROM infralink_app;
