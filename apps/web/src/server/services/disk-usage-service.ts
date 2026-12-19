import "server-only";
import { desc, eq } from "drizzle-orm";
import { diskUsageSnapshots, platformSettings } from "@openploy/db";
import {
  AUTO_PRUNE_DEFAULT_SCHEDULE,
  type AutoPruneSettingsInput,
  JOB_CHECK_DISK_USAGE,
  JOB_RUN_AUTO_PRUNE,
  nextCronRun,
  JOB_PRUNE_DOCKER_RESOURCES,
  JOB_REMOVE_ORPHANED_VOLUME,
  type PruneDockerResourcesJob,
} from "@openploy/shared";
import { enqueueJob } from "@openploy/queue";
import { logAuditEvent } from "../audit";
import { db } from "../db";

export async function getLatestDiskUsageSnapshot() {
  return db.query.diskUsageSnapshots.findFirst({ orderBy: [desc(diskUsageSnapshots.checkedAt)] });
}

export async function requestDiskUsageCheck(): Promise<void> {
  await enqueueJob(JOB_CHECK_DISK_USAGE, {});
}

export async function requestPruneDockerResources(target: PruneDockerResourcesJob["target"], allImages: boolean): Promise<void> {
  await enqueueJob(JOB_PRUNE_DOCKER_RESOURCES, { target, allImages });
}

export async function requestRemoveOrphanedVolume(volumeName: string): Promise<void> {
  await enqueueJob(JOB_REMOVE_ORPHANED_VOLUME, { volumeName });
}

export interface AutoPruneSettings extends AutoPruneSettingsInput {
  /** When the next cleanup will run, or null while it's turned off. */
  nextRunAt: Date | null;
  lastRunAt: Date | null;
  lastStatus: "success" | "failed" | null;
  lastReclaimedBytes: number | null;
  lastError: string | null;
  /** The server's time zone - the schedule is read in it. */
  timeZone: string;
}

function serverTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/**
 * Automatic cleanup is on by default, daily at midnight server time, so an
 * installation with no saved settings row yet reports exactly those defaults
 * rather than "off".
 */
export async function getAutoPruneSettings(now: Date = new Date()): Promise<AutoPruneSettings> {
  const row = await db.query.platformSettings.findFirst();

  const enabled = row?.autoPruneEnabled ?? true;
  const schedule = row?.autoPruneSchedule ?? AUTO_PRUNE_DEFAULT_SCHEDULE;
  // The stored due time is what the agent will act on; it's only missing
  // right after a change, before the agent's next tick works it out.
  const storedNext = row?.autoPruneNextRunAt ?? null;

  return {
    enabled,
    schedule,
    images: row?.autoPruneImages ?? true,
    containers: row?.autoPruneContainers ?? true,
    buildCache: row?.autoPruneBuildCache ?? true,
    nextRunAt: enabled ? (storedNext && storedNext > now ? storedNext : nextCronRun(schedule, now)) : null,
    lastRunAt: row?.autoPruneLastRunAt ?? null,
    lastStatus: row?.autoPruneLastStatus ?? null,
    lastReclaimedBytes: row?.autoPruneLastReclaimedBytes ?? null,
    lastError: row?.autoPruneLastError ?? null,
    timeZone: serverTimeZone(),
  };
}

/** Upserts the one platformSettings row, same singleton pattern as updateAcmeEmail. */
export async function updateAutoPruneSettings(organizationId: string, actorUserId: string, input: AutoPruneSettingsInput) {
  const existing = await db.query.platformSettings.findFirst();

  const values = {
    autoPruneEnabled: input.enabled,
    autoPruneSchedule: input.schedule,
    autoPruneImages: input.images,
    autoPruneContainers: input.containers,
    autoPruneBuildCache: input.buildCache,
  };
  // The agent works the next due time out from "now" whenever this is null.
  // Only reset it when the timing itself changed, so ticking a checkbox right
  // before a scheduled run doesn't skip that run.
  const timingChanged =
    !existing || existing.autoPruneEnabled !== input.enabled || existing.autoPruneSchedule !== input.schedule;

  await db.transaction(async (tx) => {
    let settingsId: string | undefined;
    if (existing) {
      await tx
        .update(platformSettings)
        .set(timingChanged ? { ...values, autoPruneNextRunAt: null } : values)
        .where(eq(platformSettings.id, existing.id));
      settingsId = existing.id;
    } else {
      const [created] = await tx.insert(platformSettings).values(values).returning({ id: platformSettings.id });
      settingsId = created?.id;
    }

    await logAuditEvent(tx, {
      organizationId,
      actorUserId,
      action: "platform_settings.update_auto_prune",
      targetType: "platform_settings",
      targetId: settingsId,
      metadata: {
        previous: existing
          ? {
              enabled: existing.autoPruneEnabled,
              schedule: existing.autoPruneSchedule,
              images: existing.autoPruneImages,
              containers: existing.autoPruneContainers,
              buildCache: existing.autoPruneBuildCache,
            }
          : null,
        enabled: input.enabled,
        schedule: input.schedule,
        images: input.images,
        containers: input.containers,
        buildCache: input.buildCache,
      },
    });
  });
}

/** "Clean now": the same job the schedule runs, using the saved settings. */
export async function requestAutoPruneNow(): Promise<void> {
  await enqueueJob(JOB_RUN_AUTO_PRUNE, {});
}
