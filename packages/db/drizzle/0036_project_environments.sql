CREATE TABLE "environments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(60) NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "compose_services" ADD COLUMN "cpu_limit" double precision;--> statement-breakpoint
ALTER TABLE "compose_services" ADD COLUMN "memory_limit_mb" integer;--> statement-breakpoint
ALTER TABLE "environments" ADD CONSTRAINT "environments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "environments_project_idx" ON "environments" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "environments_project_name_idx" ON "environments" USING btree ("project_id",lower("name"));--> statement-breakpoint
-- Added nullable first: existing services need an environment before the column can be required.
ALTER TABLE "services" ADD COLUMN "environment_id" uuid;--> statement-breakpoint
-- Every existing project gets its default "production" environment...
INSERT INTO "environments" ("id", "project_id", "name", "is_default")
SELECT gen_random_uuid(), "id", 'production', true FROM "projects";--> statement-breakpoint
-- ...and every existing service moves into its project's.
UPDATE "services" SET "environment_id" = "environments"."id"
FROM "environments"
WHERE "environments"."project_id" = "services"."project_id" AND "environments"."is_default" = true;--> statement-breakpoint
ALTER TABLE "services" ALTER COLUMN "environment_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_environment_id_environments_id_fk" FOREIGN KEY ("environment_id") REFERENCES "public"."environments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "services_environment_idx" ON "services" USING btree ("environment_id");
