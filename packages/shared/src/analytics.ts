import { z } from "zod";

export const ANALYTICS_RANGES = ["24h", "7d", "30d", "90d"] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export const ANALYTICS_RANGE_HOURS: Record<AnalyticsRange, number> = {
  "24h": 24,
  "7d": 7 * 24,
  "30d": 30 * 24,
  "90d": 90 * 24,
};

export const ANALYTICS_DEFAULT_RETENTION_DAYS = 90;
export const ANALYTICS_MIN_RETENTION_DAYS = 7;
export const ANALYTICS_MAX_RETENTION_DAYS = 365;

export const analyticsSettingsInputSchema = z.object({
  enabled: z.boolean(),
  retentionDays: z.number().int().min(ANALYTICS_MIN_RETENTION_DAYS).max(ANALYTICS_MAX_RETENTION_DAYS),
});
export type AnalyticsSettingsInput = z.infer<typeof analyticsSettingsInputSchema>;

export const analyticsOverviewInputSchema = z.object({
  serviceId: z.string().uuid(),
  range: z.enum(ANALYTICS_RANGES).default("7d"),
  // Bots are hidden unless asked for.
  includeBots: z.boolean().default(false),
});
export type AnalyticsOverviewInput = z.infer<typeof analyticsOverviewInputSchema>;
