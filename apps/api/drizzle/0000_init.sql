CREATE TABLE "b4_combination" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"catalog_version_id" uuid NOT NULL,
	"from_code" smallint NOT NULL,
	"to_code" smallint NOT NULL,
	"system_part" varchar(3) NOT NULL,
	"apparatus" varchar(3) NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	CONSTRAINT "b4_combination_uq" UNIQUE("tenant_id","catalog_version_id","from_code","to_code","system_part","apparatus"),
	CONSTRAINT "b4_combination_range_ck" CHECK ("b4_combination"."from_code" <= "b4_combination"."to_code"),
	CONSTRAINT "b4_combination_status_ck" CHECK ("b4_combination"."status" in ('active', 'retiring'))
);
--> statement-breakpoint
ALTER TABLE "b4_combination" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "catalog_version" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" integer NOT NULL,
	"label" text NOT NULL,
	"status" varchar(16) DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "catalog_version_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "catalog_version_number_uq" UNIQUE("tenant_id","number"),
	CONSTRAINT "catalog_version_status_ck" CHECK ("catalog_version"."status" in ('draft', 'published'))
);
--> statement-breakpoint
ALTER TABLE "catalog_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification_class" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"catalog_version_id" uuid NOT NULL,
	"number" smallint NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "notification_class_uq" UNIQUE("tenant_id","catalog_version_id","number")
);
--> statement-breakpoint
ALTER TABLE "notification_class" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "object_data_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"catalog_version_id" uuid NOT NULL,
	"pattern" varchar(16) NOT NULL,
	"title" text NOT NULL,
	"template_version" integer NOT NULL,
	"objects" jsonb NOT NULL,
	CONSTRAINT "object_data_template_uq" UNIQUE("tenant_id","catalog_version_id","pattern")
);
--> statement-breakpoint
ALTER TABLE "object_data_template" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "plant_code_range" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"catalog_version_id" uuid NOT NULL,
	"from_code" smallint NOT NULL,
	"to_code" smallint NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "plant_code_range_ck" CHECK ("plant_code_range"."from_code" <= "plant_code_range"."to_code")
);
--> statement-breakpoint
ALTER TABLE "plant_code_range" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "state_text" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"catalog_version_id" uuid NOT NULL,
	"reference" integer NOT NULL,
	"text" text NOT NULL,
	CONSTRAINT "state_text_uq" UNIQUE("tenant_id","catalog_version_id","reference")
);
--> statement-breakpoint
ALTER TABLE "state_text" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"actor_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"entity" varchar(32) NOT NULL,
	"entity_id" uuid,
	"operation" varchar(16) NOT NULL,
	"old_values" jsonb,
	"new_values" jsonb
);
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "domain_event" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"tx_id" "xid8" DEFAULT pg_current_xact_id() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid,
	"entity" varchar(32) NOT NULL,
	"entity_id" uuid,
	"operation" varchar(16) NOT NULL,
	"version" integer,
	"changed_fields" text[],
	"scope" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "domain_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "bacnet_object" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"field_device_id" uuid NOT NULL,
	"controller_id" uuid NOT NULL,
	"type" varchar(2) NOT NULL,
	"address" smallint NOT NULL,
	"object_name" text NOT NULL,
	"description" varchar(250) NOT NULL,
	"text_fix" text DEFAULT '' NOT NULL,
	"text_individual" text,
	"state_text" text,
	"notification_class" smallint,
	"alarm_definition" text,
	"ref_object" text,
	"hw_do" smallint DEFAULT 0 NOT NULL,
	"hw_ao" smallint DEFAULT 0 NOT NULL,
	"hw_di" smallint DEFAULT 0 NOT NULL,
	"hw_ai" smallint DEFAULT 0 NOT NULL,
	"gms_visible" boolean DEFAULT true NOT NULL,
	"bmk" text,
	"unit" text,
	"remark" text,
	"instance_number" integer,
	"responsibility" char(1) DEFAULT 'P' NOT NULL,
	"origin" varchar(8) DEFAULT 'template' NOT NULL,
	CONSTRAINT "bacnet_object_address_uq" UNIQUE("tenant_id","field_device_id","type","address"),
	CONSTRAINT "bacnet_object_name_uq" UNIQUE("tenant_id","controller_id","object_name"),
	CONSTRAINT "bacnet_object_instance_uq" UNIQUE("tenant_id","controller_id","type","instance_number"),
	CONSTRAINT "bacnet_object_type_ck" CHECK ("bacnet_object"."type" in ('AI','AO','AV','BI','BO','BV','MI','MO','MV','CA','EE','LP','NC','SC','TL')),
	CONSTRAINT "bacnet_object_address_ck" CHECK ("bacnet_object"."address" between 1 and (case when "bacnet_object"."type" = 'NC' then 999 else 99 end)),
	CONSTRAINT "bacnet_object_hw_ck" CHECK ("bacnet_object"."hw_do" >= 0 and "bacnet_object"."hw_ao" >= 0 and "bacnet_object"."hw_di" >= 0 and "bacnet_object"."hw_ai" >= 0),
	CONSTRAINT "bacnet_object_description_ck" CHECK ("bacnet_object"."description" !~ '[\r\n]'),
	CONSTRAINT "bacnet_object_responsibility_ck" CHECK ("bacnet_object"."responsibility" in ('P', 'U')),
	CONSTRAINT "bacnet_object_origin_ck" CHECK ("bacnet_object"."origin" in ('template', 'custom'))
);
--> statement-breakpoint
ALTER TABLE "bacnet_object" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "field_device" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"mstp_device_id" uuid,
	"plant_id" uuid NOT NULL,
	"system_part" varchar(3) NOT NULL,
	"apparatus" varchar(3) NOT NULL,
	"position" smallint NOT NULL,
	"room_number" text,
	"text_individual" text,
	"bmk" text,
	"responsibility" char(1) DEFAULT 'P' NOT NULL,
	"catalog_version_id" uuid NOT NULL,
	"template_pattern" varchar(16) NOT NULL,
	"template_version" integer NOT NULL,
	"enabled_optionals" text[] DEFAULT '{}'::text[] NOT NULL,
	"placeholder_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"specification" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "field_device_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "field_device_controller_key" UNIQUE("tenant_id","id","controller_id"),
	CONSTRAINT "field_device_name_uq" UNIQUE NULLS NOT DISTINCT("tenant_id","controller_id","mstp_device_id","plant_id","system_part","apparatus","position"),
	CONSTRAINT "field_device_position_ck" CHECK ("field_device"."position" between 1 and 99),
	CONSTRAINT "field_device_responsibility_ck" CHECK ("field_device"."responsibility" in ('P', 'U'))
);
--> statement-breakpoint
ALTER TABLE "field_device" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_control_cabinet" (
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"control_cabinet_id" uuid NOT NULL,
	CONSTRAINT "project_control_cabinet_pk" PRIMARY KEY("tenant_id","project_id","control_cabinet_id")
);
--> statement-breakpoint
ALTER TABLE "project_control_cabinet" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"phase" varchar(16) DEFAULT 'phase-3' NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"catalog_version_id" uuid,
	CONSTRAINT "project_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "project_dates_ck" CHECK ("project"."end_date" >= "project"."start_date"),
	CONSTRAINT "project_phase_ck" CHECK ("project"."phase" in ('phase-3', 'phase-5'))
);
--> statement-breakpoint
ALTER TABLE "project" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "building_group_iws_code" (
	"tenant_id" uuid NOT NULL,
	"building_group_id" uuid NOT NULL,
	"iws_code_id" uuid NOT NULL,
	CONSTRAINT "building_group_iws_code_pk" PRIMARY KEY("tenant_id","building_group_id","iws_code_id")
);
--> statement-breakpoint
ALTER TABLE "building_group_iws_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "building_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" smallint NOT NULL,
	"name" text NOT NULL,
	"sector" text,
	CONSTRAINT "building_group_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "building_group_number_uq" UNIQUE("tenant_id","number"),
	CONSTRAINT "building_group_number_ck" CHECK ("building_group"."number" between 1 and 999)
);
--> statement-breakpoint
ALTER TABLE "building_group" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "control_cabinet" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"building_group_id" uuid NOT NULL,
	"first_plant" smallint NOT NULL,
	"suffix" smallint DEFAULT 0 NOT NULL,
	"name" varchar(40) NOT NULL,
	"room_number" text,
	"iws_code_id" uuid,
	"number_status" varchar(16) DEFAULT 'provisional' NOT NULL,
	CONSTRAINT "control_cabinet_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "control_cabinet_group_key" UNIQUE("tenant_id","id","building_group_id"),
	CONSTRAINT "control_cabinet_number_uq" UNIQUE("tenant_id","building_group_id","first_plant","suffix"),
	CONSTRAINT "control_cabinet_first_plant_ck" CHECK ("control_cabinet"."first_plant" between 1000 and 9999),
	CONSTRAINT "control_cabinet_suffix_ck" CHECK ("control_cabinet"."suffix" between 0 and 99),
	CONSTRAINT "control_cabinet_status_ck" CHECK ("control_cabinet"."number_status" in ('provisional', 'confirmed')),
	CONSTRAINT "control_cabinet_name_ck" CHECK ("control_cabinet"."name" !~ '[\r\n]')
);
--> statement-breakpoint
ALTER TABLE "control_cabinet" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "controller_plant" (
	"tenant_id" uuid NOT NULL,
	"controller_id" uuid NOT NULL,
	"plant_id" uuid NOT NULL,
	"control_cabinet_id" uuid NOT NULL,
	CONSTRAINT "controller_plant_pk" PRIMARY KEY("tenant_id","controller_id","plant_id")
);
--> statement-breakpoint
ALTER TABLE "controller_plant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "iws_code" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"letter" char(1) NOT NULL,
	"number" smallint NOT NULL,
	CONSTRAINT "iws_code_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "iws_code_uq" UNIQUE("tenant_id","letter","number"),
	CONSTRAINT "iws_code_ck" CHECK ("iws_code"."letter" ~ '^[A-Z]$' and "iws_code"."number" between 1 and 999)
);
--> statement-breakpoint
ALTER TABLE "iws_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "mstp_device" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"controller_id" uuid NOT NULL,
	"letter" char(1) NOT NULL,
	"device_type_letter" char(1) DEFAULT 'A' NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "mstp_device_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "mstp_device_controller_key" UNIQUE("tenant_id","id","controller_id"),
	CONSTRAINT "mstp_device_uq" UNIQUE("tenant_id","controller_id","letter","device_type_letter"),
	CONSTRAINT "mstp_device_ck" CHECK ("mstp_device"."letter" ~ '^[B-Z]$' and "mstp_device"."device_type_letter" ~ '^[A-Z]$')
);
--> statement-breakpoint
ALTER TABLE "mstp_device" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "plant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"building_group_id" uuid NOT NULL,
	"control_cabinet_id" uuid NOT NULL,
	"code" smallint NOT NULL,
	"name" varchar(40) NOT NULL,
	"room_number" text,
	"number_status" varchar(16) DEFAULT 'provisional' NOT NULL,
	CONSTRAINT "plant_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "plant_cabinet_key" UNIQUE("tenant_id","id","control_cabinet_id"),
	CONSTRAINT "plant_code_uq" UNIQUE("tenant_id","building_group_id","code"),
	CONSTRAINT "plant_code_ck" CHECK ("plant"."code" between 1000 and 9999),
	CONSTRAINT "plant_status_ck" CHECK ("plant"."number_status" in ('provisional', 'confirmed')),
	CONSTRAINT "plant_name_ck" CHECK ("plant"."name" !~ '[\r\n]')
);
--> statement-breakpoint
ALTER TABLE "plant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "room" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plant_id" uuid NOT NULL,
	"kind" char(1) NOT NULL,
	"index" smallint NOT NULL,
	"room_number" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "room_uq" UNIQUE("tenant_id","plant_id","kind","index"),
	CONSTRAINT "room_ck" CHECK ("room"."kind" in ('R', 'Z') and "room"."index" between 1 and 99)
);
--> statement-breakpoint
ALTER TABLE "room" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sps_controller" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"control_cabinet_id" uuid NOT NULL,
	"letter" char(1) NOT NULL,
	"device_instance" integer NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"ip_address" text DEFAULT '' NOT NULL,
	"subnet_mask" text DEFAULT '' NOT NULL,
	"gateway" text DEFAULT '' NOT NULL,
	"vlan" text,
	"status" varchar(24) DEFAULT 'draft' NOT NULL,
	CONSTRAINT "sps_controller_tenant_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "sps_controller_cabinet_key" UNIQUE("tenant_id","id","control_cabinet_id"),
	CONSTRAINT "sps_controller_letter_uq" UNIQUE("tenant_id","control_cabinet_id","letter"),
	CONSTRAINT "sps_controller_instance_uq" UNIQUE("tenant_id","device_instance"),
	CONSTRAINT "sps_controller_letter_ck" CHECK ("sps_controller"."letter" ~ '^[A-Z]$'),
	CONSTRAINT "sps_controller_instance_ck" CHECK ("sps_controller"."device_instance" between 0 and 4194302),
	CONSTRAINT "sps_controller_status_ck" CHECK ("sps_controller"."status" in ('draft', 'review-phase-3', 'released-phase-3', 'execution-phase-5', 'review-phase-5', 'accepted'))
);
--> statement-breakpoint
ALTER TABLE "sps_controller" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tenant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"naming_scheme" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "b4_combination" ADD CONSTRAINT "b4_combination_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b4_combination" ADD CONSTRAINT "b4_combination_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_version" ADD CONSTRAINT "catalog_version_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_class" ADD CONSTRAINT "notification_class_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_class" ADD CONSTRAINT "notification_class_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object_data_template" ADD CONSTRAINT "object_data_template_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "object_data_template" ADD CONSTRAINT "object_data_template_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_code_range" ADD CONSTRAINT "plant_code_range_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant_code_range" ADD CONSTRAINT "plant_code_range_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "state_text" ADD CONSTRAINT "state_text_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "state_text" ADD CONSTRAINT "state_text_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "domain_event" ADD CONSTRAINT "domain_event_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bacnet_object" ADD CONSTRAINT "bacnet_object_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bacnet_object" ADD CONSTRAINT "bacnet_object_field_device_fk" FOREIGN KEY ("tenant_id","field_device_id","controller_id") REFERENCES "public"."field_device"("tenant_id","id","controller_id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "field_device" ADD CONSTRAINT "field_device_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_device" ADD CONSTRAINT "field_device_controller_plant_fk" FOREIGN KEY ("tenant_id","controller_id","plant_id") REFERENCES "public"."controller_plant"("tenant_id","controller_id","plant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_device" ADD CONSTRAINT "field_device_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_device" ADD CONSTRAINT "field_device_mstp_device_fk" FOREIGN KEY ("tenant_id","mstp_device_id","controller_id") REFERENCES "public"."mstp_device"("tenant_id","id","controller_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "field_device" ADD CONSTRAINT "field_device_template_fk" FOREIGN KEY ("tenant_id","catalog_version_id","template_pattern") REFERENCES "public"."object_data_template"("tenant_id","catalog_version_id","pattern") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_control_cabinet" ADD CONSTRAINT "project_control_cabinet_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_control_cabinet" ADD CONSTRAINT "project_cabinet_project_fk" FOREIGN KEY ("tenant_id","project_id") REFERENCES "public"."project"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_control_cabinet" ADD CONSTRAINT "project_cabinet_control_cabinet_fk" FOREIGN KEY ("tenant_id","control_cabinet_id") REFERENCES "public"."control_cabinet"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_catalog_version_fk" FOREIGN KEY ("tenant_id","catalog_version_id") REFERENCES "public"."catalog_version"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "building_group_iws_code" ADD CONSTRAINT "building_group_iws_code_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "building_group_iws_code" ADD CONSTRAINT "bg_iws_building_group_fk" FOREIGN KEY ("tenant_id","building_group_id") REFERENCES "public"."building_group"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "building_group_iws_code" ADD CONSTRAINT "bg_iws_iws_code_fk" FOREIGN KEY ("tenant_id","iws_code_id") REFERENCES "public"."iws_code"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "building_group" ADD CONSTRAINT "building_group_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_cabinet" ADD CONSTRAINT "control_cabinet_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_cabinet" ADD CONSTRAINT "control_cabinet_building_group_fk" FOREIGN KEY ("tenant_id","building_group_id") REFERENCES "public"."building_group"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_cabinet" ADD CONSTRAINT "control_cabinet_iws_code_fk" FOREIGN KEY ("tenant_id","building_group_id","iws_code_id") REFERENCES "public"."building_group_iws_code"("tenant_id","building_group_id","iws_code_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "controller_plant" ADD CONSTRAINT "controller_plant_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "controller_plant" ADD CONSTRAINT "controller_plant_controller_fk" FOREIGN KEY ("tenant_id","controller_id","control_cabinet_id") REFERENCES "public"."sps_controller"("tenant_id","id","control_cabinet_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "controller_plant" ADD CONSTRAINT "controller_plant_plant_fk" FOREIGN KEY ("tenant_id","plant_id","control_cabinet_id") REFERENCES "public"."plant"("tenant_id","id","control_cabinet_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iws_code" ADD CONSTRAINT "iws_code_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mstp_device" ADD CONSTRAINT "mstp_device_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mstp_device" ADD CONSTRAINT "mstp_device_controller_fk" FOREIGN KEY ("tenant_id","controller_id") REFERENCES "public"."sps_controller"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant" ADD CONSTRAINT "plant_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plant" ADD CONSTRAINT "plant_control_cabinet_fk" FOREIGN KEY ("tenant_id","control_cabinet_id","building_group_id") REFERENCES "public"."control_cabinet"("tenant_id","id","building_group_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room" ADD CONSTRAINT "room_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room" ADD CONSTRAINT "room_plant_fk" FOREIGN KEY ("tenant_id","plant_id") REFERENCES "public"."plant"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sps_controller" ADD CONSTRAINT "sps_controller_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sps_controller" ADD CONSTRAINT "sps_controller_control_cabinet_fk" FOREIGN KEY ("tenant_id","control_cabinet_id") REFERENCES "public"."control_cabinet"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b4_combination_catalog_version_ix" ON "b4_combination" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "notification_class_catalog_version_ix" ON "notification_class" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "object_data_template_catalog_version_ix" ON "object_data_template" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "plant_code_range_catalog_version_ix" ON "plant_code_range" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "state_text_catalog_version_ix" ON "state_text" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "audit_log_entity_ix" ON "audit_log" USING btree ("tenant_id","entity","entity_id","at");--> statement-breakpoint
CREATE INDEX "domain_event_tenant_seq_ix" ON "domain_event" USING btree ("tenant_id","seq");--> statement-breakpoint
CREATE INDEX "domain_event_created_ix" ON "domain_event" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "bacnet_object_controller_type_ix" ON "bacnet_object" USING btree ("controller_id","type");--> statement-breakpoint
CREATE INDEX "bacnet_object_field_device_ix" ON "bacnet_object" USING btree ("field_device_id");--> statement-breakpoint
CREATE INDEX "field_device_controller_ix" ON "field_device" USING btree ("controller_id");--> statement-breakpoint
CREATE INDEX "field_device_plant_ix" ON "field_device" USING btree ("plant_id");--> statement-breakpoint
CREATE INDEX "field_device_mstp_device_ix" ON "field_device" USING btree ("mstp_device_id");--> statement-breakpoint
CREATE INDEX "field_device_catalog_version_ix" ON "field_device" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "project_cabinet_control_cabinet_ix" ON "project_control_cabinet" USING btree ("control_cabinet_id");--> statement-breakpoint
CREATE INDEX "project_catalog_version_ix" ON "project" USING btree ("catalog_version_id");--> statement-breakpoint
CREATE INDEX "bg_iws_iws_code_ix" ON "building_group_iws_code" USING btree ("iws_code_id");--> statement-breakpoint
CREATE INDEX "control_cabinet_building_group_ix" ON "control_cabinet" USING btree ("building_group_id");--> statement-breakpoint
CREATE INDEX "control_cabinet_iws_code_ix" ON "control_cabinet" USING btree ("iws_code_id");--> statement-breakpoint
CREATE INDEX "controller_plant_plant_ix" ON "controller_plant" USING btree ("plant_id");--> statement-breakpoint
CREATE INDEX "plant_control_cabinet_ix" ON "plant" USING btree ("control_cabinet_id");--> statement-breakpoint
CREATE INDEX "plant_building_group_ix" ON "plant" USING btree ("building_group_id");--> statement-breakpoint
CREATE INDEX "sps_controller_control_cabinet_ix" ON "sps_controller" USING btree ("control_cabinet_id");--> statement-breakpoint
CREATE POLICY "b4_combination_tenant_isolation" ON "b4_combination" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "catalog_version_tenant_isolation" ON "catalog_version" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "notification_class_tenant_isolation" ON "notification_class" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "object_data_template_tenant_isolation" ON "object_data_template" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "plant_code_range_tenant_isolation" ON "plant_code_range" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "state_text_tenant_isolation" ON "state_text" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "audit_log_read" ON "audit_log" AS PERMISSIVE FOR SELECT TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "audit_log_insert" ON "audit_log" AS PERMISSIVE FOR INSERT TO public WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "domain_event_tenant_isolation" ON "domain_event" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "bacnet_object_tenant_isolation" ON "bacnet_object" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "field_device_tenant_isolation" ON "field_device" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "project_control_cabinet_tenant_isolation" ON "project_control_cabinet" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "project_tenant_isolation" ON "project" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "building_group_iws_code_tenant_isolation" ON "building_group_iws_code" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "building_group_tenant_isolation" ON "building_group" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "control_cabinet_tenant_isolation" ON "control_cabinet" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "controller_plant_tenant_isolation" ON "controller_plant" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "iws_code_tenant_isolation" ON "iws_code" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mstp_device_tenant_isolation" ON "mstp_device" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "plant_tenant_isolation" ON "plant" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "room_tenant_isolation" ON "room" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "sps_controller_tenant_isolation" ON "sps_controller" AS PERMISSIVE FOR ALL TO public USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_read_own" ON "tenant" AS PERMISSIVE FOR SELECT TO public USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_update_own" ON "tenant" AS PERMISSIVE FOR UPDATE TO public USING (id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (id = nullif(current_setting('app.tenant_id', true), '')::uuid);