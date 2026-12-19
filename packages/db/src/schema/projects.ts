import { sql } from "drizzle-orm";
import { boolean, index, pgTable, text, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { id, timestamps } from "../columns";
import { organizations } from "./orgs";
import { users } from "./auth";

export const projects = pgTable(
  "projects",
  {
    id: id(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 200 }).notNull(),
    description: text("description"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    ...timestamps(),
  },
  (table) => [index("projects_org_idx").on(table.organizationId)],
);

/**
 * A separate set of services inside one project (production, staging, ...).
 * Every project has a default one, created with it and named "production";
 * a service belongs to exactly one environment and nothing is shared between
 * them - a staging app can't be linked to production's database.
 */
export const environments = pgTable(
  "environments",
  {
    id: id(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 60 }).notNull(),
    // Exactly one per project (kept by the service layer): the one a service
    // lands in when no environment is named, and the one that can't be deleted.
    isDefault: boolean("is_default").notNull().default(false),
    ...timestamps(),
  },
  (table) => [
    index("environments_project_idx").on(table.projectId),
    // Names are unique within a project regardless of case ("Staging" vs "staging").
    uniqueIndex("environments_project_name_idx").on(table.projectId, sql`lower(${table.name})`),
  ],
);
