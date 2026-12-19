import "server-only";
import { and, count, eq, gte, isNotNull, sql } from "drizzle-orm";
import { analyticsBreakdown, analyticsHourly, analyticsVisitors, domains, platformSettings } from "@openploy/db";
import type { services } from "@openploy/db";
import {
  ANALYTICS_DEFAULT_RETENTION_DAYS,
  ANALYTICS_RANGE_HOURS,
  type AnalyticsOverviewInput,
  type AnalyticsRange,
  type AnalyticsSettingsInput,
  JOB_APPLY_ANALYTICS_CONFIG,
} from "@openploy/shared";
import { enqueueJob } from "@openploy/queue";
import { logAuditEvent } from "../audit";
import { db } from "../db";

type ServiceRow = typeof services.$inferSelect;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const BREAKDOWN_DIMENSIONS = ["page", "referrer", "browser", "os", "device"] as const;
const TOP_N = 10;

export interface AnalyticsSettings {
  enabled: boolean;
  retentionDays: number;
  /** When the last batch of log lines was read - null until the first run. */
  lastRunAt: Date | null;
  lastError: string | null;
}

export async function getAnalyticsSettings(): Promise<AnalyticsSettings> {
  const row = await db.query.platformSettings.findFirst();
  return {
    enabled: row?.analyticsEnabled ?? false,
    retentionDays: row?.analyticsRetentionDays ?? ANALYTICS_DEFAULT_RETENTION_DAYS,
    lastRunAt: row?.analyticsLastRunAt ?? null,
    lastError: row?.analyticsLastError ?? null,
  };
}

/**
 * Owner-only (the caller's procedure enforces it). Switching analytics on or
 * off changes Traefik's static config, which means restarting Traefik - so
 * the restart is queued only when that setting actually changes, never for a
 * retention-only edit. Switching on also clears the log cursor, so collection
 * starts from this moment instead of replaying whatever the log still holds.
 */
export async function updateAnalyticsSettings(organizationId: string, actorUserId: string, input: AnalyticsSettingsInput) {
  const existing = await db.query.platformSettings.findFirst();
  const wasEnabled = existing?.analyticsEnabled ?? false;
  const values = {
    analyticsEnabled: input.enabled,
    analyticsRetentionDays: input.retentionDays,
    ...(input.enabled && !wasEnabled ? { analyticsLogCursor: null, analyticsLastError: null } : {}),
  };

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
      action: "platform_settings.update_analytics",
      targetType: "platform_settings",
      targetId: settingsId,
      metadata: {
        previous: existing ? { enabled: wasEnabled, retentionDays: existing.analyticsRetentionDays } : null,
        enabled: input.enabled,
        retentionDays: input.retentionDays,
      },
    });
  });

  if (input.enabled !== wasEnabled) await enqueueJob(JOB_APPLY_ANALYTICS_CONFIG, {});
  return { success: true };
}

interface RangeWindow {
  granularity: "hour" | "day";
  since: Date;
  /** Every bucket start in the window, so the chart has no gaps. */
  buckets: string[];
}

export function rangeWindow(range: AnalyticsRange, now: Date): RangeWindow {
  const hours = ANALYTICS_RANGE_HOURS[range];
  const granularity = hours > 7 * 24 ? "day" : "hour";
  const step = granularity === "hour" ? HOUR_MS : DAY_MS;
  const count = hours / (step / HOUR_MS);

  const currentStart = new Date(now);
  if (granularity === "hour") currentStart.setUTCMinutes(0, 0, 0);
  else currentStart.setUTCHours(0, 0, 0, 0);

  const since = new Date(currentStart.getTime() - (count - 1) * step);
  const buckets = Array.from({ length: count }, (_, i) => new Date(since.getTime() + i * step).toISOString());
  return { granularity, since, buckets };
}

const num = (value: unknown): number => Number(value ?? 0);

export interface AnalyticsOverview {
  range: AnalyticsRange;
  granularity: "hour" | "day";
  includeBots: boolean;
  /** How many domains point at this service - none means there's nothing to measure. */
  domainCount: number;
  totals: {
    visitors: number;
    requests: number;
    pageviews: number;
    botRequests: number;
    bytes: number;
    /** Share of requests that got a 4xx or 5xx answer, 0-1. */
    errorRate: number;
    avgResponseMs: number;
  };
  series: Array<{ t: string; requests: number; pageviews: number; visitors: number | null }>;
  countries: Array<{ code: string; visitors: number }>;
  /** Visitors whose country couldn't be worked out (private networks, unknown addresses). */
  unknownCountryVisitors: number;
  top: Record<(typeof BREAKDOWN_DIMENSIONS)[number], Array<{ key: string; count: number }>>;
}

/** Callers must have resolved `service` through getOrgScopedService - that is the org-isolation check. */
export async function getServiceAnalytics(service: ServiceRow, input: Pick<AnalyticsOverviewInput, "range" | "includeBots">): Promise<AnalyticsOverview> {
  const window = rangeWindow(input.range, new Date());
  const inWindow = and(eq(analyticsHourly.serviceId, service.id), gte(analyticsHourly.bucket, window.since));

  // Postgres formats the bucket key itself (in UTC), so it matches rangeWindow's ISO strings exactly.
  const bucketFormat =
    window.granularity === "hour" ? sql.raw(`'YYYY-MM-DD"T"HH24":00:00.000Z"'`) : sql.raw(`'YYYY-MM-DD"T00:00:00.000Z"'`);
  const bucketKey = sql<string>`to_char(${analyticsHourly.bucket} at time zone 'UTC', ${bucketFormat})`;

  const [totalsRow, seriesRows, visitorDayRows, visitorsRow, countryRows, domainRow, ...breakdowns] = await Promise.all([
    db
      .select({
        requests: sql`coalesce(sum(${analyticsHourly.requests}), 0)`,
        pageviews: sql`coalesce(sum(${analyticsHourly.pageviews}), 0)`,
        botRequests: sql`coalesce(sum(${analyticsHourly.botRequests}), 0)`,
        bytes: sql`coalesce(sum(${analyticsHourly.bytes}), 0)`,
        errors: sql`coalesce(sum(${analyticsHourly.status4xx} + ${analyticsHourly.status5xx}), 0)`,
        durationMs: sql`coalesce(sum(${analyticsHourly.durationMsSum}), 0)`,
      })
      .from(analyticsHourly)
      .where(inWindow),
    db
      .select({
        t: bucketKey,
        requests: sql`sum(${analyticsHourly.requests})`,
        botRequests: sql`sum(${analyticsHourly.botRequests})`,
        pageviews: sql`sum(${analyticsHourly.pageviews})`,
      })
      .from(analyticsHourly)
      .where(inWindow)
      .groupBy(bucketKey),
    // One row per visitor per day: the daily visitor counts for the chart.
    window.granularity === "day"
      ? db
          .select({ day: sql<string>`${analyticsVisitors.day}::text`, visitors: count() })
          .from(analyticsVisitors)
          .where(and(eq(analyticsVisitors.serviceId, service.id), gte(analyticsVisitors.lastSeen, window.since)))
          .groupBy(analyticsVisitors.day)
      : Promise.resolve([]),
    db
      .select({ value: count() })
      .from(analyticsVisitors)
      .where(and(eq(analyticsVisitors.serviceId, service.id), gte(analyticsVisitors.lastSeen, window.since))),
    db
      .select({ code: analyticsVisitors.country, visitors: count() })
      .from(analyticsVisitors)
      .where(and(eq(analyticsVisitors.serviceId, service.id), gte(analyticsVisitors.lastSeen, window.since)))
      .groupBy(analyticsVisitors.country),
    db.select({ value: count() }).from(domains).where(eq(domains.serviceId, service.id)),
    ...BREAKDOWN_DIMENSIONS.map((dimension) =>
      db
        .select({ key: analyticsBreakdown.key, count: sql`sum(${analyticsBreakdown.count})` })
        .from(analyticsBreakdown)
        .where(
          and(
            eq(analyticsBreakdown.serviceId, service.id),
            eq(analyticsBreakdown.dimension, dimension),
            gte(analyticsBreakdown.bucket, window.since),
          ),
        )
        .groupBy(analyticsBreakdown.key)
        .orderBy(sql`sum(${analyticsBreakdown.count}) desc`)
        .limit(TOP_N),
    ),
  ]);

  const humanRequests = num(totalsRow[0]?.requests);
  const botRequests = num(totalsRow[0]?.botRequests);
  const requests = humanRequests + (input.includeBots ? botRequests : 0);

  const byBucket = new Map(seriesRows.map((row) => [row.t, row]));
  const visitorsByDay = new Map(visitorDayRows.map((row) => [`${row.day}T00:00:00.000Z`, row.visitors]));
  const series = window.buckets.map((t) => {
    const row = byBucket.get(t);
    return {
      t,
      requests: num(row?.requests) + (input.includeBots ? num(row?.botRequests) : 0),
      pageviews: num(row?.pageviews),
      visitors: window.granularity === "day" ? (visitorsByDay.get(t) ?? 0) : null,
    };
  });

  const countries = countryRows
    .filter((row): row is { code: string; visitors: number } => row.code !== null)
    .map((row) => ({ code: row.code, visitors: row.visitors }))
    .sort((a, b) => b.visitors - a.visitors);

  const top = Object.fromEntries(
    BREAKDOWN_DIMENSIONS.map((dimension, index) => [
      dimension,
      (breakdowns[index] ?? []).map((row) => ({ key: row.key, count: num(row.count) })),
    ]),
  ) as AnalyticsOverview["top"];

  return {
    range: input.range,
    granularity: window.granularity,
    includeBots: input.includeBots,
    domainCount: domainRow[0]?.value ?? 0,
    totals: {
      visitors: visitorsRow[0]?.value ?? 0,
      requests,
      pageviews: num(totalsRow[0]?.pageviews),
      botRequests,
      bytes: num(totalsRow[0]?.bytes),
      errorRate: humanRequests > 0 ? num(totalsRow[0]?.errors) / humanRequests : 0,
      avgResponseMs: humanRequests > 0 ? Math.round(num(totalsRow[0]?.durationMs) / humanRequests) : 0,
    },
    series,
    countries,
    unknownCountryVisitors: countryRows.find((row) => row.code === null)?.visitors ?? 0,
    top,
  };
}
