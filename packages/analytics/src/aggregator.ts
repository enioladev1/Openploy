import { createHmac } from "node:crypto";
import type { AccessLogEntry } from "./access-log";
import { classifyUserAgent } from "./classify";
import { isPageView, pageKey, referrerKey } from "./page";

export const BREAKDOWN_DIMENSIONS = ["page", "referrer", "browser", "os", "device"] as const;
export type BreakdownDimension = (typeof BREAKDOWN_DIMENSIONS)[number];

export const OTHER_KEY = "(other)";
/** Per service, hour and dimension. Page paths and referrers are chosen by strangers, so their number must not be able to grow without bound. */
export const MAX_KEYS_PER_BUCKET = 100;

export interface HourlyRow {
  serviceId: string;
  bucket: Date;
  requests: number;
  pageviews: number;
  botRequests: number;
  bytes: number;
  status4xx: number;
  status5xx: number;
  durationMsSum: number;
}

export interface BreakdownRow {
  serviceId: string;
  bucket: Date;
  dimension: BreakdownDimension;
  key: string;
  count: number;
}

export interface VisitorRow {
  serviceId: string;
  /** UTC day, YYYY-MM-DD. */
  day: string;
  /** Salted hash - the IP address itself is never kept. */
  hash: string;
  country: string | null;
  firstSeen: Date;
  lastSeen: Date;
}

export interface AggregatorOptions {
  lookupCountry: (ip: string) => string | null;
  /** The secret that makes visitor hashes unlinkable across days; rotates daily and old ones are deleted. */
  saltForDay: (day: string) => string;
}

export function hourBucket(date: Date): Date {
  const bucket = new Date(date);
  bucket.setUTCMinutes(0, 0, 0);
  return bucket;
}

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Folds individual requests into the compact rows analytics stores: hourly
 * totals, hourly "top N" breakdowns of page views, and one row per visitor
 * per day. Nothing about a single request survives - no IP, no full user
 * agent, no timestamp finer than the hour (visitors keep first/last seen).
 */
export class AnalyticsAggregator {
  private hourly = new Map<string, HourlyRow>();
  private breakdown = new Map<string, BreakdownRow>();
  private breakdownKeyCounts = new Map<string, number>();
  private visitors = new Map<string, VisitorRow>();

  constructor(private readonly options: AggregatorOptions) {}

  add(serviceId: string, entry: AccessLogEntry): void {
    const bucket = hourBucket(entry.at);
    const agent = classifyUserAgent(entry.userAgent);
    const row = this.hourlyRow(serviceId, bucket);

    if (agent.isBot) {
      row.botRequests += 1;
      return;
    }

    row.requests += 1;
    row.bytes += entry.bytes;
    row.durationMsSum += entry.durationMs;
    if (entry.status >= 500) row.status5xx += 1;
    else if (entry.status >= 400) row.status4xx += 1;

    this.addVisitor(serviceId, entry);

    if (!isPageView(entry.method, entry.path, entry.accept, entry.status)) return;
    row.pageviews += 1;
    this.count(serviceId, bucket, "page", pageKey(entry.path));
    this.count(serviceId, bucket, "referrer", referrerKey(entry.referer, entry.host));
    this.count(serviceId, bucket, "browser", agent.browser);
    this.count(serviceId, bucket, "os", agent.os);
    this.count(serviceId, bucket, "device", agent.device);
  }

  private hourlyRow(serviceId: string, bucket: Date): HourlyRow {
    const id = `${serviceId}|${bucket.getTime()}`;
    let row = this.hourly.get(id);
    if (!row) {
      row = { serviceId, bucket, requests: 0, pageviews: 0, botRequests: 0, bytes: 0, status4xx: 0, status5xx: 0, durationMsSum: 0 };
      this.hourly.set(id, row);
    }
    return row;
  }

  private count(serviceId: string, bucket: Date, dimension: BreakdownDimension, key: string): void {
    const bucketId = `${serviceId}|${bucket.getTime()}|${dimension}`;
    let finalKey = key;
    if (!this.breakdown.has(`${bucketId}|${key}`)) {
      const used = this.breakdownKeyCounts.get(bucketId) ?? 0;
      if (used >= MAX_KEYS_PER_BUCKET) finalKey = OTHER_KEY;
      else this.breakdownKeyCounts.set(bucketId, used + 1);
    }
    const id = `${bucketId}|${finalKey}`;
    const existing = this.breakdown.get(id);
    if (existing) existing.count += 1;
    else this.breakdown.set(id, { serviceId, bucket, dimension, key: finalKey, count: 1 });
  }

  private addVisitor(serviceId: string, entry: AccessLogEntry): void {
    const day = utcDay(entry.at);
    const hash = createHmac("sha256", this.options.saltForDay(day))
      .update(`${serviceId}\n${entry.clientIp}\n${entry.userAgent}`)
      .digest("hex")
      .slice(0, 32);
    const id = `${serviceId}|${day}|${hash}`;
    const existing = this.visitors.get(id);
    if (existing) {
      if (entry.at < existing.firstSeen) existing.firstSeen = entry.at;
      if (entry.at > existing.lastSeen) existing.lastSeen = entry.at;
      return;
    }
    this.visitors.set(id, {
      serviceId,
      day,
      hash,
      country: this.options.lookupCountry(entry.clientIp),
      firstSeen: entry.at,
      lastSeen: entry.at,
    });
  }

  result(): { hourly: HourlyRow[]; breakdown: BreakdownRow[]; visitors: VisitorRow[] } {
    return {
      hourly: [...this.hourly.values()],
      breakdown: [...this.breakdown.values()],
      visitors: [...this.visitors.values()],
    };
  }
}
