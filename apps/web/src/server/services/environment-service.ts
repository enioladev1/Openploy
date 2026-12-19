import "server-only";
import { and, count, eq, sql } from "drizzle-orm";
import { environments, getOrgScopedProject, services } from "@openploy/db";
import type { Database } from "@openploy/db";
import {
  type CreateEnvironmentInput,
  DEFAULT_ENVIRONMENT_NAME,
  type DeleteEnvironmentInput,
  MAX_ENVIRONMENTS_PER_PROJECT,
  type RenameEnvironmentInput,
} from "@openploy/shared";
import { logAuditEvent } from "../audit";
import { db } from "../db";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";

type DbOrTx = Pick<Database, "insert">;

/** Creates a project's default environment. Called inside the transaction that creates the project, so a project never exists without one. */
export async function createDefaultEnvironment(dbOrTx: DbOrTx, projectId: string) {
  const [created] = await dbOrTx
    .insert(environments)
    .values({ projectId, name: DEFAULT_ENVIRONMENT_NAME, isDefault: true })
    .returning();
  if (!created) throw new Error("Failed to create the default environment");
  return created;
}

async function requireProject(organizationId: string, projectId: string) {
  const project = await getOrgScopedProject(db, organizationId, projectId);
  if (!project) throw new NotFoundError("Project not found");
  return project;
}

/** Looks the environment up by project AND id, so an id from another project (or another organization) is simply not found. */
async function requireEnvironment(projectId: string, environmentId: string) {
  const environment = await db.query.environments.findFirst({
    where: and(eq(environments.id, environmentId), eq(environments.projectId, projectId)),
  });
  if (!environment) throw new NotFoundError("Environment not found");
  return environment;
}

/**
 * The environment a new service goes into: the one named, which must belong to
 * this project, or the project's default. Callers must already have resolved
 * the project through getOrgScopedProject.
 */
export async function resolveEnvironmentId(projectId: string, environmentId?: string): Promise<string> {
  if (environmentId) return (await requireEnvironment(projectId, environmentId)).id;
  const fallback = await db.query.environments.findFirst({
    where: and(eq(environments.projectId, projectId), eq(environments.isDefault, true)),
  });
  if (!fallback) throw new NotFoundError("Environment not found");
  return fallback.id;
}

/** The project's environments, the default first then oldest first, each with how many services it holds. Caller must have resolved the project via getProject. */
export async function listEnvironments(projectId: string) {
  return db
    .select({
      id: environments.id,
      name: environments.name,
      isDefault: environments.isDefault,
      createdAt: environments.createdAt,
      serviceCount: count(services.id),
    })
    .from(environments)
    .leftJoin(services, eq(services.environmentId, environments.id))
    .where(eq(environments.projectId, projectId))
    .groupBy(environments.id)
    .orderBy(sql`${environments.isDefault} desc`, environments.createdAt);
}

function isNameTaken(error: unknown): boolean {
  const text = error instanceof Error ? `${error.message} ${String((error as { cause?: unknown }).cause ?? "")}` : "";
  return text.includes("environments_project_name_idx");
}

export async function createEnvironment(organizationId: string, actorUserId: string, input: CreateEnvironmentInput) {
  await requireProject(organizationId, input.projectId);

  const existing = await listEnvironments(input.projectId);
  if (existing.length >= MAX_ENVIRONMENTS_PER_PROJECT) {
    throw new ValidationError(`A project can have at most ${MAX_ENVIRONMENTS_PER_PROJECT} environments`);
  }
  if (existing.some((environment) => environment.name.toLowerCase() === input.name.toLowerCase())) {
    throw new ValidationError(`There is already an environment called "${input.name}" in this project`);
  }

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(environments)
        .values({ projectId: input.projectId, name: input.name, isDefault: false })
        .returning();
      if (!created) throw new Error("Failed to create environment");
      await logAuditEvent(tx, {
        organizationId,
        actorUserId,
        action: "environment.create",
        targetType: "environment",
        targetId: created.id,
        metadata: { projectId: input.projectId, name: created.name },
      });
      return created;
    });
  } catch (error) {
    // Two creations racing past the check above: the unique index decides.
    if (isNameTaken(error)) throw new ValidationError(`There is already an environment called "${input.name}" in this project`);
    throw error;
  }
}

export async function renameEnvironment(organizationId: string, actorUserId: string, input: RenameEnvironmentInput) {
  await requireProject(organizationId, input.projectId);
  const environment = await requireEnvironment(input.projectId, input.environmentId);

  const siblings = await listEnvironments(input.projectId);
  if (siblings.some((other) => other.id !== environment.id && other.name.toLowerCase() === input.name.toLowerCase())) {
    throw new ValidationError(`There is already an environment called "${input.name}" in this project`);
  }

  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(environments)
        .set({ name: input.name })
        .where(and(eq(environments.id, environment.id), eq(environments.projectId, input.projectId)))
        .returning();
      if (!updated) throw new NotFoundError("Environment not found");
      await logAuditEvent(tx, {
        organizationId,
        actorUserId,
        action: "environment.rename",
        targetType: "environment",
        targetId: environment.id,
        metadata: { projectId: input.projectId, from: environment.name, to: updated.name },
      });
      return updated;
    });
  } catch (error) {
    if (isNameTaken(error)) throw new ValidationError(`There is already an environment called "${input.name}" in this project`);
    throw error;
  }
}

/**
 * Only an empty, non-default environment can be deleted - never a cascade over
 * its services, same rule as deleting a project: the user removes services
 * (and so consciously decides about their data) first.
 */
export async function deleteEnvironment(organizationId: string, actorUserId: string, input: DeleteEnvironmentInput) {
  await requireProject(organizationId, input.projectId);
  const environment = await requireEnvironment(input.projectId, input.environmentId);

  if (environment.isDefault) throw new ForbiddenError("The default environment can't be deleted");

  const [{ value: serviceCount } = { value: 0 }] = await db
    .select({ value: count() })
    .from(services)
    .where(eq(services.environmentId, environment.id));
  if (serviceCount > 0) {
    throw new ForbiddenError(
      `"${environment.name}" still has ${serviceCount} service${serviceCount === 1 ? "" : "s"} in it. Delete them before deleting the environment.`,
    );
  }

  await db.transaction(async (tx) => {
    await tx.delete(environments).where(and(eq(environments.id, environment.id), eq(environments.projectId, input.projectId)));
    await logAuditEvent(tx, {
      organizationId,
      actorUserId,
      action: "environment.delete",
      targetType: "environment",
      targetId: environment.id,
      metadata: { projectId: input.projectId, name: environment.name },
    });
  });
}
