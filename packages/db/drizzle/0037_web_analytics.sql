CREATE TABLE "analytics_breakdown" (
	"service_id" uuid NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"dimension" varchar(16) NOT NULL,
	"key" varchar(200) NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_breakdown_service_id_bucket_dimension_key_pk" PRIMARY KEY("service_id","bucket","dimension","key")
);
--> statement-breakpoint
CREATE TABLE "analytics_hourly" (
	"service_id" uuid NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"pageviews" integer DEFAULT 0 NOT NULL,
	"bot_requests" integer DEFAULT 0 NOT NULL,
	"bytes" bigint DEFAULT 0 NOT NULL,
	"status_4xx" integer DEFAULT 0 NOT NULL,
	"status_5xx" integer DEFAULT 0 NOT NULL,
	"duration_ms_sum" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_hourly_service_id_bucket_pk" PRIMARY KEY("service_id","bucket")
);
--> statement-breakpoint
CREATE TABLE "analytics_visitors" (
	"service_id" uuid NOT NULL,
	"day" date NOT NULL,
	"hash" varchar(32) NOT NULL,
	"country" varchar(2),
	"first_seen" timestamp with time zone NOT NULL,
	"last_seen" timestamp with time zone NOT NULL,
	CONSTRAINT "analytics_visitors_service_id_day_hash_pk" PRIMARY KEY("service_id","day","hash")
);
--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "analytics_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "analytics_retention_days" integer DEFAULT 90 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "analytics_log_cursor" varchar(40);--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "analytics_last_run_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "analytics_last_pruned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "analytics_last_error" text;--> statement-breakpoint
ALTER TABLE "analytics_breakdown" ADD CONSTRAINT "analytics_breakdown_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytics_hourly" ADD CONSTRAINT "analytics_hourly_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytics_visitors" ADD CONSTRAINT "analytics_visitors_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analytics_breakdown_bucket_idx" ON "analytics_breakdown" USING btree ("bucket");--> statement-breakpoint
CREATE INDEX "analytics_hourly_bucket_idx" ON "analytics_hourly" USING btree ("bucket");--> statement-breakpoint
CREATE INDEX "analytics_visitors_day_idx" ON "analytics_visitors" USING btree ("day");