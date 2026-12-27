ALTER TABLE "customer_offer" DROP CONSTRAINT "customer_offer_estimate_uq";--> statement-breakpoint
ALTER TABLE "price_book" ADD COLUMN "created_by_name" text;--> statement-breakpoint
UPDATE "price_book" AS entry SET created_by_name = COALESCE((SELECT m.display_name FROM tenant_member AS m WHERE m.tenant_id=entry.tenant_id AND m.company_id=entry.company_id AND m.user_id=entry.created_by), 'Ehemaliges Mitglied');--> statement-breakpoint
ALTER TABLE "price_book" ALTER COLUMN "created_by_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "cost_estimate" ADD COLUMN "created_by_name" text;--> statement-breakpoint
UPDATE "cost_estimate" AS entry SET created_by_name = COALESCE((SELECT m.display_name FROM tenant_member AS m WHERE m.tenant_id=entry.tenant_id AND m.company_id=entry.company_id AND m.user_id=entry.created_by), 'Ehemaliges Mitglied');--> statement-breakpoint
ALTER TABLE "cost_estimate" ALTER COLUMN "created_by_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_offer" ADD COLUMN "created_by_name" text;--> statement-breakpoint
UPDATE "customer_offer" AS entry SET created_by_name = COALESCE((SELECT m.display_name FROM tenant_member AS m WHERE m.tenant_id=entry.tenant_id AND m.company_id=entry.company_id AND m.user_id=entry.created_by), 'Ehemaliges Mitglied');--> statement-breakpoint
ALTER TABLE "customer_offer" ALTER COLUMN "created_by_name" SET NOT NULL;
