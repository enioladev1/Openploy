import { bigint, date, index, integer, pgTable, primaryKey, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { services } from "./services";

/**
 * Web analytics, built from Traefik's access log by apps/agent's
 * process-analytics-logs worker. Everything here is aggregated: no row
 * describes a single request, and no IP address or full user agent is ever
 * stored.
 */

/** Totals per service per UTC hour. Bots are only counted, never broken down. */
export const analyticsHourly = pgTable(
  "analytics_hourly",
  {
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    bucket: timestamp("bucket", { withTimezone: true }).notNull(),
    requests: integer("requests").notNull().default(0),
    pageviews: integer("pageviews").notNull().default(0),
    botRequests: integer("bot_requests").notNull().default(0),
    bytes: bigint("bytes", { mode: "number" }).notNull().default(0),
    status4xx: integer("status_4xx").notNull().default(0),
    status5xx: integer("status_5xx").notNull().default(0),
    durationMsSum: bigint("duration_ms_sum", { mode: "number" }).notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.serviceId, table.bucket] }), index("analytics_hourly_bucket_idx").on(table.bucket)],
);

/** Page views by page, referrer, browser, operating system and device - at most ~100 keys per service/hour/dimension. */
export const analyticsBreakdown = pgTable(
  "analytics_breakdown",
  {
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    bucket: timestamp("bucket", { withTimezone: true }).notNull(),
    dimension: varchar("dimension", { length: 16 }).notNull(),
    key: varchar("key", { length: 200 }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.serviceId, table.bucket, table.dimension, table.key] }),
    index("analytics_breakdown_bucket_idx").on(table.bucket),
  ],
);

/**
 * One row per visitor per UTC day. `hash` is an HMAC of IP + user agent with
 * a per-day key derived from the master key (never stored), so it can't be
 * reversed back to an address from the database alone and the same person
 * can't be followed from one day to the next.
 */
export const analyticsVisitors = pgTable(
  "analytics_visitors",
  {
    serviceId: uuid("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    hash: varchar("hash", { length: 32 }).notNull(),
    country: varchar("country", { length: 2 }),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.serviceId, table.day, table.hash] }),
    index("analytics_visitors_day_idx").on(table.day),
  ],
);
