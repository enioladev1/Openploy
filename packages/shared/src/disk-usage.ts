import { CronExpressionParser } from "cron-parser";
import { z } from "zod";
import { cronExpressionSchema } from "./cron-jobs";

/** Every day at midnight, in the server's own time zone. */
export const AUTO_PRUNE_DEFAULT_SCHEDULE = "0 0 * * *";

/** A cleanup walks the whole Docker host, so it shouldn't be scheduled more often than this. */
export const AUTO_PRUNE_MIN_INTERVAL_MINUTES = 60;

/** The next time a cron expression fires after `from`, in this process's time zone - null if it isn't a valid expression. */
export function nextCronRun(expression: string, from: Date = new Date()): Date | null {
  try {
    return CronExpressionParser.parse(expression, { currentDate: from }).next().toDate();
  } catch {
    return null;
  }
}

/** True when the schedule's next few runs are each at least `minutes` apart. */
export function isAtLeastEvery(expression: string, minutes: number): boolean {
  try {
    const interval = CronExpressionParser.parse(expression);
    let previous = interval.next().toDate().getTime();
    for (let i = 0; i < 5; i++) {
      const next = interval.next().toDate().getTime();
      if (next - previous < minutes * 60_000) return false;
      previous = next;
    }
    return true;
  } catch {
    return false;
  }
}

export const autoPruneSettingsInputSchema = z
  .object({
    enabled: z.boolean(),
    schedule: cronExpressionSchema.refine((value) => isAtLeastEvery(value, AUTO_PRUNE_MIN_INTERVAL_MINUTES), {
      message: "Cleanup can run at most once an hour",
    }),
    images: z.boolean(),
    containers: z.boolean(),
    buildCache: z.boolean(),
  })
  .refine((value) => !value.enabled || value.images || value.containers || value.buildCache, {
    message: "Pick at least one thing to clean",
    path: ["images"],
  });
export type AutoPruneSettingsInput = z.infer<typeof autoPruneSettingsInputSchema>;
