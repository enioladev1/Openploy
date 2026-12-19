import "server-only";
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { deployments, platformSettings } from "@openploy/db";
import type { services } from "@openploy/db";
import {
  JOB_ROLLBACK_APPLICATION,
  ROLLBACK_DEFAULT_KEEP_DAYS,
  ROLLBACK_DEFAULT_KEEP_VERSIONS,
  selectRollbackTargets,
  type RollbackRetentionInput,
} from "@openploy/shared";
import { enqueueJob } from "@openploy/queue";
import { logAuditEvent } from "../audit";
import { db } from "../db";
import { ForbiddenError, NotFoundError } from "../errors";
import { isServiceDeploying, withoutEnvSnapshot } from "./deployment-service";

type ServiceRow = typeof services.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getRollbackRetention(): Promise<RollbackRetentionInput> {
  const row = await db.query.platformSettings.findFirst();
  return {
    keepVersions: row?.rollbackKeepVersions ?? ROLLBACK_DEFAULT_KEEP_VERSIONS,
    keepDays: row?.rollbackKeepDays ?? ROLLBACK_DEFAULT_KEEP_DAYS,
  };
}

/** Upserts the one platformSettings row, same singleton pattern as updateAutoPruneSettings. */
export async function updateRollbackRetention(organizationId: string, actorUserId: string, input: RollbackRetentionInput) {
  const existing = await db.query.platformSettings.findFirst();
  const values = { rollbackKeepVersions: input.keepVersions, rollbackKeepDays: input.keepDays };

  await db.transaction(async (tx) => {
    let settingsId: string | undefined;
    if (existing) {
      await tx.update(platformSettings).set(values).where(eq(platformSettings.id, existing.id));
      settingsId = existing.id;
    } else {
      const [created] = await tx.insert(platformSettings).values(values).returning({ id: platformSettings.id });
      settingsId = created?.id;
    }
    await logAuditEvent(tx, {
      organizationId,
      actorUserId,
      action: "platform_settings.update_rollback_retention",
      targetType: "platform_settings",
      targetId: settingsId,
      metadata: {
        previous: existing ? { keepVersions: existing.rollbackKeepVersions, keepDays: existing.rollbackKeepDays } : null,
        keepVersions: input.keepVersions,
        keepDays: input.keepDays,
      },
    });
  });
}

/**
 * The images of this app's earlier versions that can still be rolled back to
 * (see selectRollbackTargets - the same rule the agent's image cleanup keeps
 * by). Empty for anything that isn't an application: databases and compose
 * stacks have no rollback. Callers must have resolved `service` through
 * getOrgScopedService.
 */
export async function getRollbackTargetImages(service: ServiceRow): Promise<Set<string>> {
  if (service.type !== "application") return new Set();
  const { keepVersions, keepDays } = await getRollbackRetention();
  if (keepVersions <= 0) return new Set();

  const since = new Date(Date.now() - (keepDays + 1) * DAY_MS);
  const candidates = await db
    .select({
      id: deployments.id,
      status: deployments.status,
      imageTag: deployments.imageTag,
      createdAt: deployments.createdAt,
      finishedAt: deployments.finishedAt,
    })
    .from(deployments)
    .where(
      and(
        eq(deployments.serviceId, service.id),
        eq(deployments.status, "success"),
        isNotNull(deployments.imageTag),
        gte(deployments.createdAt, since),
      ),
    );

  let currentImageTag: string | null = null;
  if (service.currentDeploymentId) {
    const current = await db.query.deployments.findFirst({
      columns: { imageTag: true },
      where: and(eq(deployments.id, service.currentDeploymentId), eq(deployments.serviceId, service.id)),
    });
    currentImageTag = current?.imageTag ?? null;
  }

  const targets = selectRollbackTargets(candidates, { currentImageTag, keepVersions, keepDays });
  return new Set(targets.map((target) => target.imageTag!));
}

/**
 * Queues a rollback: a NEW deployment (so history only moves forward) that the
 * agent fills with the old version's image and saved variables. Callers must
 * have resolved `service` through getOrgScopedService - that is the
 * org-isolation check; everything here is then scoped to that service.
 */
export async function requestRollback(
  organizationId: string,
  service: ServiceRow,
  actorUserId: string,
  targetDeploymentId: string,
  idempotencyKey: string,
) {
  if (service.type !== "application") throw new ForbiddenError("Only applications can be rolled back");

  const existing = await db.query.deployments.findFirst({
    where: and(eq(deployments.serviceId, service.id), eq(deployments.idempotencyKey, idempotencyKey)),
  });
  if (existing) return withoutEnvSnapshot(existing);

  const target = await db.query.deployments.findFirst({
    columns: { envSnapshot: false },
    extras: { hasSavedVariables: sql<boolean>`${deployments.envSnapshot} is not null`.as("has_saved_variables") },
    where: and(eq(deployments.id, targetDeploymentId), eq(deployments.serviceId, service.id)),
  });
  if (!target) throw new NotFoundError("Deployment not found");

  if (await isServiceDeploying(service.id)) {
    throw new ForbiddenError("A deployment is already running - wait for it to finish, or cancel it, before rolling back");
  }

  const available = await getRollbackTargetImages(service);
  if (target.status !== "success" || !target.imageTag || !available.has(target.imageTag)) {
    throw new ForbiddenError("This version can no longer be rolled back to");
  }

  const row = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(deployments)
      .values({
        serviceId: service.id,
        status: "queued",
        triggeredBy: "rollback",
        triggeredByUserId: actorUserId,
        idempotencyKey,
        rollbackOfDeploymentId: target.id,
        commitSha: target.commitSha,
        commitMessage: target.commitMessage,
        commitAuthor: target.commitAuthor,
      })
      .returning();
    if (!created) throw new Error("Failed to create deployment");

    // Names and ids only - never variable values, and the snapshot itself stays out.
    await logAuditEvent(tx, {
      organizationId,
      actorUserId,
      action: "deployment.rollback",
      targetType: "service",
      targetId: service.id,
      metadata: {
        deploymentId: created.id,
        rolledBackTo: target.id,
        commitSha: target.commitSha,
        restoresSavedVariables: target.hasSavedVariables,
      },
    });
    return created;
  });

  await enqueueJob(JOB_ROLLBACK_APPLICATION, { deploymentId: row.id });
  return withoutEnvSnapshot(row);
}
