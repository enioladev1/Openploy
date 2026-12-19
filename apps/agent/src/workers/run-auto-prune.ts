import { eq } from "drizzle-orm";
import { platformSettings } from "@openploy/db";
import { getDiskUsage, pruneBuildCache, pruneStoppedContainers, pruneUnusedImages, type DiskUsageSummary } from "@openploy/docker";
import { db } from "../db";
import { getRollbackKeepTags } from "../rollback-images";
import { processCheckDiskUsageJob } from "./check-disk-usage";

/**
 * Anything created or stopped more recently than this is left for the next
 * run. A deploy builds or pulls an image first and only then points its
 * service at it; without a margin a cleanup landing in between could remove
 * the image that deploy is about to use.
 */
const RECENT_GRACE_SECONDS = 60 * 60;

// Volumes are left out on purpose: they hold app data, and "not used by a
// container" is also true of a stopped service's volume.
function reclaimableTotal(summary: DiskUsageSummary): number {
  return summary.images.totalBytes + summary.containers.totalBytes + summary.buildCache.totalBytes;
}

/**
 * The scheduled (or "Clean now") cleanup. What it removes is exactly what the
 * disk usage page's Prune buttons remove, with the safeguards in
 * packages/docker: stopped containers, images no container or service still
 * needs (a service you stopped keeps its image; an app keeps the earlier
 * versions it can be rolled back to), and unused build cache.
 * Volumes are never touched.
 *
 * Steps run independently - one failing doesn't skip the rest - and the
 * outcome is saved either way so the settings page can show it.
 */
export async function processRunAutoPruneJob(): Promise<void> {
  const settings = await db.query.platformSettings.findFirst();
  if (!settings) return;

  const before = await getDiskUsage();
  const errors: string[] = [];

  const steps: Array<[string, boolean, () => Promise<unknown>]> = [
    ["containers", settings.autoPruneContainers, () => pruneStoppedContainers({ olderThanSeconds: RECENT_GRACE_SECONDS })],
    [
      "images",
      settings.autoPruneImages,
      // Older versions an app can still be rolled back to stay; everything else old goes.
      async () =>
        pruneUnusedImages({ includeTagged: true, minAgeSeconds: RECENT_GRACE_SECONDS, keepTags: await getRollbackKeepTags() }),
    ],
    ["build cache", settings.autoPruneBuildCache, () => pruneBuildCache()],
  ];
  for (const [label, enabled, run] of steps) {
    if (!enabled) continue;
    try {
      await run();
    } catch (err) {
      errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let reclaimedBytes = 0;
  try {
    const after = await getDiskUsage();
    reclaimedBytes = Math.max(0, reclaimableTotal(before) - reclaimableTotal(after));
  } catch (err) {
    errors.push(`measuring: ${err instanceof Error ? err.message : String(err)}`);
  }

  await db
    .update(platformSettings)
    .set({
      autoPruneLastRunAt: new Date(),
      autoPruneLastStatus: errors.length === 0 ? "success" : "failed",
      autoPruneLastReclaimedBytes: reclaimedBytes,
      autoPruneLastError: errors.length === 0 ? null : errors.join("; ").slice(0, 2000),
    })
    .where(eq(platformSettings.id, settings.id));

  // So the disk usage page's numbers already reflect what was just freed.
  await processCheckDiskUsageJob();
}
