ALTER TABLE "b4_combination" ADD COLUMN "origin" varchar(16) DEFAULT 'master' NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_version" ADD COLUMN "base_number" integer;--> statement-breakpoint
ALTER TABLE "b4_combination" ADD CONSTRAINT "b4_combination_origin_ck" CHECK ("b4_combination"."origin" in ('master', 'request'));