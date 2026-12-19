import { createHmac } from "node:crypto";
import { eq, inArray, lt, sql } from "drizzle-orm";
import {
  AnalyticsAggregator,
  type BreakdownRow,
  type HourlyRow,
  type VisitorRow,
  lookupCountry,
  parseAccessLogLine,
} from "@openploy/analytics";
import { loadMasterKey } from "@openploy/crypto";
import {
  analyticsBreakdown,
  analyticsHourly,
  analyticsVisitors,
  domains,
  platformSettings,
} from "@openploy/db";
import { readServiceLogsSince } from "@openploy/docker";
import { db } from "../db";
import { getTraefikServiceName } from "../traefik-acme";

/** One run never takes on more than this, so a traffic spike is worked off over a few runs instead of exhausting memory. */
const MAX_LINES_PER_RUN = 200_000;
const INSERT_CHUNK = 500;
const PRUNE_EVERY_MS = 60 * 60 * 1000;

/**
 * Docker prints timestamps in RFC 3339 with the trailing zeros of the
 * fraction trimmed, so "10:00:00.5Z" and "10:00:00.12Z" don't compare right as
 * plain strings. Padding the fraction to nine digits makes string order equal
 * time order.
 */
export function normalizeDockerTimestamp(timestamp: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z$/.exec(timestamp);
  if (!match) return null;
  return `${match[1]}.${(match[2] ?? "").padEnd(9, "0")}Z`;
}

/**
 * The key visitor hashes are made with, for one UTC day. Derived from the
 * master key and never stored: someone holding only a copy of the database
 * can't brute-force the (small) space of IP addresses back out of the
 * hashes, and each day's hashes are unrelated to the previous day's.
 */
function visitorSaltForDay(day: string): string {
  return createHmac("sha256", loadMasterKey().key).update(`openploy:analytics-visitor:${day}`).digest("hex");
}

function chunks<T>(rows: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) result.push(rows.slice(i, i + INSERT_CHUNK));
  return result;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function saveRows(tx: Tx, rows: { hourly: HourlyRow[]; breakdown: BreakdownRow[]; visitors: VisitorRow[] }) {
  for (const chunk of chunks(rows.hourly)) {
    await tx
      .insert(analyticsHourly)
      .values(chunk)
      .onConflictDoUpdate({
        target: [analyticsHourly.serviceId, analyticsHourly.bucket],
        set: {
          requests: sql`${analyticsHourly.requests} + excluded.requests`,
          pageviews: sql`${analyticsHourly.pageviews} + excluded.pageviews`,
          botRequests: sql`${analyticsHourly.botRequests} + excluded.bot_requests`,
          bytes: sql`${analyticsHourly.bytes} + excluded.bytes`,
          status4xx: sql`${analyticsHourly.status4xx} + excluded.status_4xx`,
          status5xx: sql`${analyticsHourly.status5xx} + excluded.status_5xx`,
          durationMsSum: sql`${analyticsHourly.durationMsSum} + excluded.duration_ms_sum`,
        },
      });
  }
  for (const chunk of chunks(rows.breakdown)) {
    await tx
      .insert(analyticsBreakdown)
      .values(chunk)
      .onConflictDoUpdate({
        target: [analyticsBreakdown.serviceId, analyticsBreakdown.bucket, analyticsBreakdown.dimension, analyticsBreakdown.key],
        set: { count: sql`${analyticsBreakdown.count} + excluded.count` },
      });
  }
  for (const chunk of chunks(rows.visitors)) {
    await tx
      .insert(analyticsVisitors)
      .values(chunk)
      .onConflictDoUpdate({
        target: [analyticsVisitors.serviceId, analyticsVisitors.day, analyticsVisitors.hash],
        set: {
          firstSeen: sql`least(${analyticsVisitors.firstSeen}, excluded.first_seen)`,
          lastSeen: sql`greatest(${analyticsVisitors.lastSeen}, excluded.last_seen)`,
          country: sql`coalesce(${analyticsVisitors.country}, excluded.country)`,
        },
      });
  }
}

/** Which service each domain id belongs to - only ids that actually exist, so a made-up router name can't create rows. */
async function loadServiceIdsByDomain(domainIds: string[]): Promise<Map<string, string>> {
  if (domainIds.length === 0) return new Map();
  const rows = await db.query.domains.findMany({
    where: inArray(domains.id, domainIds),
    columns: { id: true, serviceId: true },
  });
  return new Map(rows.map((row) => [row.id, row.serviceId]));
}

async function pruneIfDue(settings: typeof platformSettings.$inferSelect, now: Date): Promise<void> {
  if (settings.analyticsLastPrunedAt && now.getTime() - settings.analyticsLastPrunedAt.getTime() < PRUNE_EVERY_MS) return;

  const cutoff = new Date(now.getTime() - settings.analyticsRetentionDays * 24 * 60 * 60 * 1000);
  const cutoffDay = cutoff.toISOString().slice(0, 10);
  await db.delete(analyticsHourly).where(lt(analyticsHourly.bucket, cutoff));
  await db.delete(analyticsBreakdown).where(lt(analyticsBreakdown.bucket, cutoff));
  await db.delete(analyticsVisitors).where(lt(analyticsVisitors.day, cutoffDay));
  await db.update(platformSettings).set({ analyticsLastPrunedAt: now }).where(eq(platformSettings.id, settings.id));
}

/**
 * Reads the access-log lines Traefik wrote since the last run and folds them
 * into analytics. The cursor (the Docker timestamp of the last line handled)
 * is saved in the same transaction as the counts, so a crash can neither
 * count a request twice nor skip one.
 *
 * Everything in the log is untrusted - a visitor chose the path, user agent
 * and referrer - so lines go through parseAccessLogLine, which only accepts
 * what it can validate, and only domains that exist in our database are
 * counted. Nothing from a line is ever used to build a command or a query.
 */
export async function processAnalyticsJob(): Promise<void> {
  const settings = await db.query.platformSettings.findFirst();
  if (!settings) return;
  const now = new Date();

  // Old data is removed on schedule even if collection has been switched off since.
  await pruneIfDue(settings, now);
  if (!settings.analyticsEnabled) return;

  try {
    // First run since turning analytics on: start from this moment, never replay old log.
    if (!settings.analyticsLogCursor) {
      await db
        .update(platformSettings)
        .set({ analyticsLogCursor: normalizeDockerTimestamp(now.toISOString()), analyticsLastRunAt: now, analyticsLastError: null })
        .where(eq(platformSettings.id, settings.id));
      return;
    }

    const cursor = settings.analyticsLogCursor;
    const sinceSeconds = Math.floor(new Date(cursor).getTime() / 1000);
    const lines = await readServiceLogsSince(getTraefikServiceName(), sinceSeconds);
    // Traefik isn't running (restarting, or being replaced): try again next minute.
    if (lines === null) return;

    const aggregator = new AnalyticsAggregator({ lookupCountry, saltForDay: visitorSaltForDay });
    const entries = [];
    let newCursor = cursor;
    let handled = 0;

    for (const { timestamp, line } of lines) {
      const normalized = normalizeDockerTimestamp(timestamp);
      if (!normalized || normalized <= cursor) continue;
      if (handled >= MAX_LINES_PER_RUN) break;
      handled += 1;
      newCursor = normalized;
      const entry = parseAccessLogLine(line);
      if (entry) entries.push(entry);
    }

    const serviceByDomain = await loadServiceIdsByDomain([...new Set(entries.map((entry) => entry.domainId))]);
    for (const entry of entries) {
      const serviceId = serviceByDomain.get(entry.domainId);
      if (serviceId) aggregator.add(serviceId, entry);
    }

    await db.transaction(async (tx) => {
      await saveRows(tx, aggregator.result());
      await tx
        .update(platformSettings)
        .set({ analyticsLogCursor: newCursor, analyticsLastRunAt: now, analyticsLastError: null })
        .where(eq(platformSettings.id, settings.id));
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await db
      .update(platformSettings)
      .set({ analyticsLastError: message.slice(0, 500) })
      .where(eq(platformSettings.id, settings.id));
    throw error;
  }
}
