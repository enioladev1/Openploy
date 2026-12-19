import { and, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { deployments, services } from "@openploy/db";
import { ROLLBACK_DEFAULT_KEEP_DAYS, ROLLBACK_DEFAULT_KEEP_VERSIONS, selectRollbackTargets } from "@openploy/shared";
import { db } from "./db";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The local image tags of every earlier version an app can still be rolled
 * back to, for the image cleanup to leave alone. Uses the same
 * selectRollbackTargets the web app uses to decide who gets a Rollback button,
 * so a button is never shown for an image the cleanup is about to remove.
 *
 * The version running now isn't listed: a Swarm service always protects its
 * own image (see packages/docker's pruneUnusedImages). Anything outside the
 * window is simply not listed, so the cleanup removes it.
 */
export async function getRollbackKeepTags(now: Date = new Date()): Promise<Set<string>> {
  const settings = await db.query.platformSettings.findFirst();
  const keepVersions = settings?.rollbackKeepVersions ?? ROLLBACK_DEFAULT_KEEP_VERSIONS;
  const keepDays = settings?.rollbackKeepDays ?? ROLLBACK_DEFAULT_KEEP_DAYS;
  if (keepVersions <= 0) return new Set();

  // A day of slack on the SQL side; selectRollbackTargets applies the exact cutoff.
  const since = new Date(now.getTime() - (keepDays + 1) * DAY_MS);
  const candidates = await db
    .select({
      id: deployments.id,
      serviceId: deployments.serviceId,
      status: deployments.status,
      imageTag: deployments.imageTag,
      createdAt: deployments.createdAt,
      finishedAt: deployments.finishedAt,
    })
    .from(deployments)
    .where(and(eq(deployments.status, "success"), isNotNull(deployments.imageTag), gte(deployments.createdAt, since)));
  if (candidates.length === 0) return new Set();

  // Each service's running image, which never counts as one of its versions to keep.
  const running = await db
    .select({ id: services.id, currentDeploymentId: services.currentDeploymentId })
    .from(services)
    .where(isNotNull(services.currentDeploymentId));
  const currentIds = running.map((row) => row.currentDeploymentId!).filter(Boolean);
  const currentRows =
    currentIds.length === 0
      ? []
      : await db
          .select({ id: deployments.id, imageTag: deployments.imageTag })
          .from(deployments)
          .where(inArray(deployments.id, currentIds));
  const imageByDeployment = new Map(currentRows.map((row) => [row.id, row.imageTag]));
  const currentImageByService = new Map(
    running.map((row) => [row.id, imageByDeployment.get(row.currentDeploymentId!) ?? null]),
  );

  const byService = new Map<string, typeof candidates>();
  for (const row of candidates) {
    const list = byService.get(row.serviceId);
    if (list) list.push(row);
    else byService.set(row.serviceId, [row]);
  }

  const keep = new Set<string>();
  for (const [serviceId, rows] of byService) {
    const targets = selectRollbackTargets(rows, {
      currentImageTag: currentImageByService.get(serviceId) ?? null,
      keepVersions,
      keepDays,
      now,
    });
    for (const target of targets) keep.add(target.imageTag!);
  }
  return keep;
}
