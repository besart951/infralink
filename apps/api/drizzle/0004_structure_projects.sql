ALTER TABLE "project" ADD COLUMN "status" varchar(16) DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "control_cabinet" ADD COLUMN "remark" text;--> statement-breakpoint
ALTER TABLE "control_cabinet" ADD COLUMN "import_issue" text;--> statement-breakpoint
ALTER TABLE "plant" ADD COLUMN "remark" text;--> statement-breakpoint
ALTER TABLE "plant" ADD COLUMN "import_issue" text;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_status_ck" CHECK ("project"."status" in ('open', 'closed'));