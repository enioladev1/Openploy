import { getDockerClient } from "./client";

// Docker's own /system/df response shape (dockerode's own .df() types this as
// `any`) - only the fields this module actually reads are declared.
interface RawDiskUsage {
  Images: Array<{
    Id?: string;
    RepoTags?: string[] | null;
    Created?: number;
    Size?: number;
    SharedSize?: number;
    Containers?: number;
  }>;
  Containers: Array<{ SizeRootFs?: number; State?: string }>;
  Volumes: Array<{ Name: string; UsageData?: { Size?: number; RefCount?: number } | null }>;
  BuildCache: Array<{ Size?: number; InUse?: boolean }>;
}

export interface DiskUsageCategory {
  totalCount: number;
  activeCount: number;
  totalBytes: number;
  reclaimableBytes: number;
}

export interface DiskUsageSummary {
  images: DiskUsageCategory;
  containers: DiskUsageCategory;
  volumes: DiskUsageCategory;
  buildCache: DiskUsageCategory;
}

/**
 * Mirrors what `docker system df` itself computes from the same raw listing -
 * Docker doesn't return these aggregates directly, only the per-object arrays.
 */
export async function getDiskUsage(): Promise<DiskUsageSummary> {
  const docker = getDockerClient();
  const raw = (await docker.df()) as RawDiskUsage;

  const images = raw.Images ?? [];
  const containers = raw.Containers ?? [];
  const volumes = raw.Volumes ?? [];
  const buildCache = raw.BuildCache ?? [];

  const imageActive = images.filter((image) => (image.Containers ?? 0) > 0);
  const containerActive = containers.filter((container) => container.State === "running");
  const volumeActive = volumes.filter((volume) => (volume.UsageData?.RefCount ?? 0) > 0);
  const buildCacheActive = buildCache.filter((entry) => entry.InUse);

  const sum = (items: Array<{ size: number }>) => items.reduce((total, item) => total + item.size, 0);

  return {
    images: {
      totalCount: images.length,
      activeCount: imageActive.length,
      totalBytes: sum(images.map((i) => ({ size: i.Size ?? 0 }))),
      reclaimableBytes: sum(images.filter((i) => (i.Containers ?? 0) === 0).map((i) => ({ size: i.Size ?? 0 }))),
    },
    containers: {
      totalCount: containers.length,
      activeCount: containerActive.length,
      totalBytes: sum(containers.map((c) => ({ size: c.SizeRootFs ?? 0 }))),
      reclaimableBytes: sum(
        containers.filter((c) => c.State !== "running").map((c) => ({ size: c.SizeRootFs ?? 0 })),
      ),
    },
    volumes: {
      totalCount: volumes.length,
      activeCount: volumeActive.length,
      totalBytes: sum(volumes.map((v) => ({ size: v.UsageData?.Size ?? 0 }))),
      reclaimableBytes: sum(
        volumes.filter((v) => (v.UsageData?.RefCount ?? 0) === 0).map((v) => ({ size: v.UsageData?.Size ?? 0 })),
      ),
    },
    buildCache: {
      totalCount: buildCache.length,
      activeCount: buildCacheActive.length,
      totalBytes: sum(buildCache.map((b) => ({ size: b.Size ?? 0 }))),
      reclaimableBytes: sum(buildCache.filter((b) => !b.InUse).map((b) => ({ size: b.Size ?? 0 }))),
    },
  };
}

export interface PruneResult {
  reclaimedBytes: number;
  count: number;
}

/**
 * Only ever removes containers already in "exited"/"created" state - Docker itself never lets this touch a running container.
 * `olderThanSeconds` leaves recently stopped ones alone (e.g. a crash-looping service's last attempts, still useful for debugging).
 */
export async function pruneStoppedContainers(options: { olderThanSeconds?: number } = {}): Promise<PruneResult> {
  const docker = getDockerClient();
  const result = await docker.pruneContainers(
    options.olderThanSeconds ? { filters: { until: [`${options.olderThanSeconds}s`] } } : {},
  );
  return { reclaimedBytes: result.SpaceReclaimed ?? 0, count: result.ContainersDeleted?.length ?? 0 };
}

/**
 * Image IDs that a Swarm service still points at, running or not.
 *
 * Docker's own "unused" check only looks at containers. This platform's
 * "Stop" scales a service to 0, which leaves it with no container at all but
 * still needing its image to start again - so by Docker's notion that image
 * is unused, and a plain `docker image prune -a` would delete it. The
 * service spec is the real record of what's still wanted.
 */
async function getServiceReferencedImageIds(): Promise<Set<string>> {
  const docker = getDockerClient();
  const services = await docker.listServices();
  const ids = new Set<string>();
  for (const service of services) {
    const taskTemplate = service.Spec?.TaskTemplate as { ContainerSpec?: { Image?: string } } | undefined;
    const ref = taskTemplate?.ContainerSpec?.Image;
    if (!ref) continue;
    // "name:tag@sha256:..." - try the pinned form and the plain name:tag, whichever this host knows.
    for (const candidate of new Set([ref, ref.split("@")[0]!])) {
      try {
        const info = await docker.getImage(candidate).inspect();
        ids.add(info.Id);
      } catch {
        // Not on this host (or not resolvable) - nothing to protect.
      }
    }
  }
  return ids;
}

const MAX_IMAGE_PRUNE_PASSES = 5;

/**
 * Removes images nothing is using: no container (running or stopped) and no
 * Swarm service (including ones scaled to 0) references them.
 *
 * `includeTagged` widens from untagged leftovers to old deployment images
 * (each deploy tags a new image; the previous tag survives until pruned).
 * `minAgeSeconds` skips images created that recently, so an image that was
 * just built or pulled for a deploy still in flight isn't removed before
 * its service is pointed at it.
 *
 * `keepTags` are image tags to leave alone even though nothing runs them -
 * the earlier versions an app can still be rolled back to.
 *
 * Done in passes: removing a child image is what frees its parent layers.
 * reclaimedBytes is an estimate from the removed images' unshared size.
 */
export async function pruneUnusedImages(
  options: { includeTagged?: boolean; minAgeSeconds?: number; keepTags?: ReadonlySet<string> } = {},
): Promise<PruneResult> {
  const docker = getDockerClient();
  const protectedIds = await getServiceReferencedImageIds();
  const nowSeconds = Math.floor(Date.now() / 1000);

  let reclaimedBytes = 0;
  let count = 0;
  for (let pass = 0; pass < MAX_IMAGE_PRUNE_PASSES; pass++) {
    const raw = (await docker.df()) as RawDiskUsage;
    let removedThisPass = 0;

    for (const image of raw.Images ?? []) {
      if (!image.Id || protectedIds.has(image.Id)) continue;
      if (image.Containers !== 0) continue; // in use - or Docker didn't report it, so assume it is
      if (options.minAgeSeconds && nowSeconds - (image.Created ?? 0) < options.minAgeSeconds) continue;

      const tags = (image.RepoTags ?? []).filter((tag) => tag !== "<none>:<none>");
      if (tags.length > 0 && !options.includeTagged) continue;
      // One kept tag keeps the whole image: removing the others would still leave it, but a partial untag is pointless.
      if (options.keepTags && tags.some((tag) => options.keepTags!.has(tag))) continue;

      try {
        // Removing every tag deletes the image; an untagged one is removed by ID.
        if (tags.length > 0) {
          for (const tag of tags) await docker.getImage(tag).remove();
        } else {
          await docker.getImage(image.Id).remove();
        }
        removedThisPass++;
        count++;
        reclaimedBytes += Math.max(0, (image.Size ?? 0) - Math.max(0, image.SharedSize ?? 0));
      } catch {
        // A child image still depends on it, or something grabbed it meanwhile - the next pass or run gets it.
      }
    }

    if (removedThisPass === 0) break;
  }

  return { reclaimedBytes, count };
}

/**
 * Cached build layers only - never touches a running container or a tagged image.
 *
 * Bypasses dockerode's own `pruneBuilder()` wrapper: unlike every other prune
 * method it has, that one builds its request without forwarding any options
 * into the query string, so passing `all: true` through it is silently
 * dropped and only non-shared cache ever gets removed - a small fraction of
 * what getDiskUsage() reports as reclaimable. Dialing the same
 * `/build/prune?` endpoint directly (mirroring how dockerode's own
 * pruneImages does it correctly) is the only way to actually request it.
 */
export async function pruneBuildCache(): Promise<{ reclaimedBytes: number }> {
  const docker = getDockerClient();
  const result = await new Promise<{ SpaceReclaimed?: number }>((resolve, reject) => {
    docker.modem.dial(
      {
        path: "/build/prune?",
        method: "POST",
        options: { all: true },
        statusCodes: { 200: true, 500: "server error" },
      },
      (err, data) => (err ? reject(err) : resolve(data as { SpaceReclaimed?: number })),
    );
  });
  return { reclaimedBytes: result.SpaceReclaimed ?? 0 };
}

export interface DockerVolumeInfo {
  name: string;
  sizeBytes: number;
  refCount: number;
}

/**
 * Raw listing only - deliberately does NOT decide what's "safe to remove".
 * A Swarm service scaled to 0 (this platform's own "Stop" action) has zero
 * containers referencing its volume, which would make Docker's own
 * container-reference-based unused check wrongly call it orphaned - the
 * caller must cross-reference against the platform's own service records
 * instead (see apps/agent's check-disk-usage worker), never Docker's notion
 * of "in use" alone.
 */
export async function listVolumesWithUsage(): Promise<DockerVolumeInfo[]> {
  const docker = getDockerClient();
  const raw = (await docker.df()) as RawDiskUsage;
  return (raw.Volumes ?? []).map((volume) => ({
    name: volume.Name,
    sizeBytes: volume.UsageData?.Size ?? 0,
    refCount: volume.UsageData?.RefCount ?? 0,
  }));
}

/** Caller must already have verified this volume's owning service no longer exists - see the safety note on listVolumesWithUsage. */
export async function removeVolume(name: string): Promise<void> {
  const docker = getDockerClient();
  await docker.getVolume(name).remove();
}
