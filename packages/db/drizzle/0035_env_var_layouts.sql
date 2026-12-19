CREATE TABLE "environment_variable_layouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"service_id" uuid NOT NULL,
	"scope" "env_var_scope" NOT NULL,
	"layout_encrypted" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "environment_variable_layouts" ADD CONSTRAINT "environment_variable_layouts_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "environment_variable_layouts_service_scope_idx" ON "environment_variable_layouts" USING btree ("service_id","scope");