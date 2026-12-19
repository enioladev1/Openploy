import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../schema/index";
import { domains, environments, organizations, projects, services, users } from "../schema/index";

/**
 * A real Postgres (PGlite, in-process, no server or Docker needed) with every
 * migration applied - for tests that must prove SQL actually does what it
 * claims: upserts that add to existing rows, aggregates, constraints. Mocks
 * can't tell you that. Tests only; never imported by the apps themselves.
 */
export async function createTestDb() {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)) });
  return db;
}

type TestDb = Awaited<ReturnType<typeof createTestDb>>;

/** A user, organization, project, default environment and one application service with one domain - the smallest real chain a service-level feature needs. */
export async function seedTestService(db: TestDb, label = "a") {
  const [user] = await db.insert(users).values({ email: `${label}@example.com`, passwordHash: "x", name: label }).returning();
  const [organization] = await db.insert(organizations).values({ name: `org-${label}`, ownerId: user!.id }).returning();
  const [project] = await db
    .insert(projects)
    .values({ name: `project-${label}`, organizationId: organization!.id, createdByUserId: user!.id })
    .returning();
  const [environment] = await db
    .insert(environments)
    .values({ projectId: project!.id, name: "production", isDefault: true })
    .returning();
  const [service] = await db
    .insert(services)
    .values({ name: `service-${label}`, projectId: project!.id, environmentId: environment!.id, type: "application", createdByUserId: user!.id })
    .returning();
  const [domain] = await db.insert(domains).values({ serviceId: service!.id, host: `${label}.example.com` }).returning();
  return { user: user!, organization: organization!, project: project!, service: service!, domain: domain! };
}
