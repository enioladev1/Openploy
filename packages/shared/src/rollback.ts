import { z } from "zod";
import { envVarReferenceFieldSchema } from "./services";

/** How many earlier versions of an app can be rolled back to, unless the owner changes it. */
export const ROLLBACK_DEFAULT_KEEP_VERSIONS = 3;
export const ROLLBACK_MAX_KEEP_VERSIONS = 10;
/** Versions older than this stop being rollback targets, however few there are. */
export const ROLLBACK_DEFAULT_KEEP_DAYS = 14;
export const ROLLBACK_MAX_KEEP_DAYS = 90;

export const rollbackRetentionInputSchema = z.object({
  // 0 turns rollback off: no earlier version is kept as a target.
  keepVersions: z.number().int().min(0).max(ROLLBACK_MAX_KEEP_VERSIONS),
  keepDays: z.number().int().min(1).max(ROLLBACK_MAX_KEEP_DAYS),
});
export type RollbackRetentionInput = z.infer<typeof rollbackRetentionInputSchema>;

export const rollbackDeploymentInputSchema = z.object({
  serviceId: z.string().uuid(),
  // The earlier deployment to go back to.
  deploymentId: z.string().uuid(),
  // Same purpose as triggerDeploymentInputSchema's key: a double-click or a
  // retried request must not queue two rollbacks.
  idempotencyKey: z.string().uuid(),
});
export type RollbackDeploymentInput = z.infer<typeof rollbackDeploymentInputSchema>;

/**
 * What a deployment ran with, kept so a rollback can restore it. Only the
 * runtime variables (build-time ones are already baked into the image), and
 * only the ciphertext: values stay encrypted exactly as in environment_variables,
 * so a snapshot never holds a plain secret. A variable linked to a database
 * keeps the link, not the value - the live credentials are looked up again on
 * rollback, because a password rotated since then would otherwise be restored
 * stale and the old version couldn't reach its database.
 */
export const envSnapshotEntrySchema = z.object({
  key: z.string().min(1).max(200),
  isSecret: z.boolean(),
  valueEncrypted: z.string().max(200_000).nullable(),
  referencesServiceId: z.string().uuid().nullable(),
  referencesField: envVarReferenceFieldSchema.nullable(),
});
export type EnvSnapshotEntry = z.infer<typeof envSnapshotEntrySchema>;

export const envSnapshotSchema = z.array(envSnapshotEntrySchema).max(2000);
export type EnvSnapshot = z.infer<typeof envSnapshotSchema>;

const UUID_PATTERN = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

/**
 * True only for an image this platform built for this very service
 * (`<registry>/app-<serviceId>:<deploymentId>`). A rollback is handed an image
 * name from the database, so the agent checks it with this before running it -
 * a row can never make it start some other service's (or an arbitrary) image.
 */
export function isServiceImageTag(serviceId: string, imageTag: string): boolean {
  if (!z.string().uuid().safeParse(serviceId).success) return false;
  return new RegExp(`^[A-Za-z0-9._:/-]+/app-${serviceId}:${UUID_PATTERN}$`, "i").test(imageTag);
}

export interface RollbackCandidate {
  id: string;
  status: string;
  imageTag: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}

/**
 * Which earlier deployments of one app can still be rolled back to: the
 * newest `keepVersions` distinct images, from successful deployments no older
 * than `keepDays`, leaving out the image running right now. Newest first.
 *
 * Distinct images, not distinct rows: a rollback is itself a deployment of an
 * older image, and listing both would spend two of the allowed versions on one.
 * The web app uses this to decide who gets a Rollback button, and the agent
 * uses it to decide which images the cleanup must keep - one function, so the
 * two can't disagree.
 */
export function selectRollbackTargets<T extends RollbackCandidate>(
  deployments: readonly T[],
  options: { currentImageTag: string | null; keepVersions: number; keepDays: number; now?: Date },
): T[] {
  if (options.keepVersions <= 0) return [];
  const now = (options.now ?? new Date()).getTime();
  const oldestAllowed = now - options.keepDays * 24 * 60 * 60 * 1000;
  const timeOf = (deployment: T) => (deployment.finishedAt ?? deployment.createdAt).getTime();

  const seenImages = new Set<string>();
  const targets: T[] = [];
  const newestFirst = deployments
    .filter((deployment) => deployment.status === "success" && deployment.imageTag !== null)
    .sort((a, b) => timeOf(b) - timeOf(a));

  for (const deployment of newestFirst) {
    const imageTag = deployment.imageTag!;
    if (imageTag === options.currentImageTag || seenImages.has(imageTag)) continue;
    if (timeOf(deployment) < oldestAllowed) continue;
    seenImages.add(imageTag);
    targets.push(deployment);
    if (targets.length >= options.keepVersions) break;
  }
  return targets;
}
