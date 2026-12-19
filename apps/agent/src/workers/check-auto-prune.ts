import { CronExpressionParser } from "cron-parser";
import { and, eq } from "drizzle-orm";
import { platformSettings } from "@openploy/db";
import { JOB_RUN_AUTO_PRUNE } from "@openploy/shared";
import { enqueueJob } from "@openploy/queue";
import { db } from "../db";

/**
 * Runs every minute (see index.ts) and enqueues run-auto-prune when the saved
 * schedule is due - same "tick" design as check-due-cron-jobs.ts. The schedule
 * is read in this process's own time zone, i.e. the server's.
 *
 * What's stored is the next due time, not the last run: a schedule that was
 * just turned on or edited has no due time yet, so it's worked out from now.
 * That way enabling this (or updating to a version that has it) never kicks
 * off a surprise cleanup - the first one is the next scheduled time.
 */
export async function processCheckAutoPruneJob(now: Date = new Date()): Promise<void> {
  const settings = await db.query.platformSettings.findFirst();
  if (!settings || !settings.autoPruneEnabled) return;

  let nextRun: Date;
  try {
    nextRun = CronExpressionParser.parse(settings.autoPruneSchedule, { currentDate: now }).next().toDate();
  } catch {
    // Malformed expression - the web side validates it, but never let a bad row break the tick.
    return;
  }

  const dueAt = settings.autoPruneNextRunAt;
  if (!dueAt) {
    await db.update(platformSettings).set({ autoPruneNextRunAt: nextRun }).where(eq(platformSettings.id, settings.id));
    return;
  }
  if (dueAt.getTime() > now.getTime()) return;

  // Claimed by moving the due time forward, only if nobody changed it since
  // we read it - so two ticks (or an edit landing right now) can't both run it.
  const claimed = await db
    .update(platformSettings)
    .set({ autoPruneNextRunAt: nextRun })
    .where(and(eq(platformSettings.id, settings.id), eq(platformSettings.autoPruneNextRunAt, dueAt)))
    .returning({ id: platformSettings.id });
  if (claimed.length === 0) return;

  await enqueueJob(JOB_RUN_AUTO_PRUNE, {});
}
