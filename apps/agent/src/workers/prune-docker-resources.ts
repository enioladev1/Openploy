import { pruneBuildCache, pruneStoppedContainers, pruneUnusedImages } from "@openploy/docker";
import type { PruneDockerResourcesJob } from "@openploy/shared";
import { getRollbackKeepTags } from "../rollback-images";
import { processCheckDiskUsageJob } from "./check-disk-usage";

/**
 * Containers and build cache use Docker's own prune calls, which never touch
 * a running container. Images go through pruneUnusedImages, which also keeps
 * every image a Swarm service still points at - Docker's own image prune
 * would delete the image of a service scaled to 0 (this platform's "Stop").
 * Volumes are deliberately not a target here - see
 * check-disk-usage.ts's note on why Docker's own "unused" notion isn't
 * enough for those; they go through remove-orphaned-volume.ts instead, one
 * at a time, cross-referenced against the platform's own records.
 */
export async function processPruneDockerResourcesJob(job: PruneDockerResourcesJob): Promise<void> {
  if (job.target === "containers") {
    await pruneStoppedContainers();
  } else if (job.target === "images") {
    // Old deployment images are only removed when asked for ("allImages"), and
    // even then the versions an app can still be rolled back to are kept.
    await pruneUnusedImages({
      includeTagged: job.allImages,
      ...(job.allImages ? { keepTags: await getRollbackKeepTags() } : {}),
    });
  } else {
    await pruneBuildCache();
  }

  // So the next snapshot the UI reads already reflects what was just reclaimed.
  await processCheckDiskUsageJob();
}
