ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_schedule" varchar(100) DEFAULT '0 0 * * *' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_images" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_containers" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_build_cache" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_next_run_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_last_run_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_last_status" varchar(20);--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_last_reclaimed_bytes" bigint;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "auto_prune_last_error" text;