ALTER TABLE "deployments" ADD COLUMN "env_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN "rollback_of_deployment_id" uuid;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "rollback_keep_versions" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD COLUMN "rollback_keep_days" integer DEFAULT 14 NOT NULL;