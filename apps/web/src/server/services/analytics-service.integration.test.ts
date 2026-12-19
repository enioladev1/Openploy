import { beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, seedTestService } from "@openploy/db/testing";

// Runs the real queries on a real (in-process) Postgres, so a wrong GROUP BY,
// bucket format or join shows up here instead of on a customer's dashboard.
const holder = vi.hoisted(() => ({ db: null as any }));
vi.mock("../db", () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock("@openploy/queue", () => ({ enqueueJob: async () => undefined }));
vi.mock("../audit", () => ({ logAuditEvent: async () => undefined }));

const { analyticsBreakdown, analyticsHourly, analyticsVisitors } = await import("@openploy/db");
const { getServiceAnalytics, rangeWindow } = await import("./analytics-service");

let a: Awaited<ReturnType<typeof seedTestService>>;
let b: Awaited<ReturnType<typeof seedTestService>>;
const now = new Date();
const hoursAgo = (hours: number) => {
  const date = new Date(now.getTime() - hours * 3600_000);
  date.setUTCMinutes(0, 0, 0);
  return date;
};
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

beforeAll(async () => {
  holder.db = await createTestDb();
  a = await seedTestService(holder.db, "a");
  b = await seedTestService(holder.db, "b");

  await holder.db.insert(analyticsHourly).values([
    { serviceId: a.service.id, bucket: hoursAgo(1), requests: 100, pageviews: 40, botRequests: 30, bytes: 5000, status4xx: 5, status5xx: 5, durationMsSum: 2000 },
    { serviceId: a.service.id, bucket: hoursAgo(2), requests: 50, pageviews: 10, botRequests: 0, bytes: 1000, status4xx: 0, status5xx: 0, durationMsSum: 500 },
    { serviceId: a.service.id, bucket: hoursAgo(24 * 10), requests: 70, pageviews: 20, botRequests: 5, bytes: 700, status4xx: 7, status5xx: 0, durationMsSum: 700 },
    // Another service's traffic must never leak in.
    { serviceId: b.service.id, bucket: hoursAgo(1), requests: 9999, pageviews: 9999, botRequests: 9999, bytes: 1, status4xx: 0, status5xx: 0, durationMsSum: 1 },
  ]);

  const seen = hoursAgo(1);
  await holder.db.insert(analyticsVisitors).values([
    { serviceId: a.service.id, day: dayOf(seen), hash: "v1", country: "NG", firstSeen: seen, lastSeen: seen },
    { serviceId: a.service.id, day: dayOf(seen), hash: "v2", country: "NG", firstSeen: seen, lastSeen: seen },
    { serviceId: a.service.id, day: dayOf(seen), hash: "v3", country: "US", firstSeen: seen, lastSeen: seen },
    { serviceId: a.service.id, day: dayOf(seen), hash: "v4", country: null, firstSeen: seen, lastSeen: seen },
    { serviceId: a.service.id, day: dayOf(hoursAgo(24 * 10)), hash: "old", country: "DE", firstSeen: hoursAgo(24 * 10), lastSeen: hoursAgo(24 * 10) },
    { serviceId: b.service.id, day: dayOf(seen), hash: "other", country: "FR", firstSeen: seen, lastSeen: seen },
  ]);

  await holder.db.insert(analyticsBreakdown).values([
    { serviceId: a.service.id, bucket: hoursAgo(1), dimension: "page", key: "/", count: 30 },
    { serviceId: a.service.id, bucket: hoursAgo(2), dimension: "page", key: "/", count: 10 },
    { serviceId: a.service.id, bucket: hoursAgo(1), dimension: "page", key: "/pricing", count: 5 },
    { serviceId: a.service.id, bucket: hoursAgo(1), dimension: "browser", key: "Chrome", count: 35 },
    { serviceId: b.service.id, bucket: hoursAgo(1), dimension: "page", key: "/secret", count: 1 },
  ]);
}, 120_000);

describe("getServiceAnalytics (real SQL)", () => {
  it("totals only this service's traffic in the window, bots excluded by default", async () => {
    const result = await getServiceAnalytics(a.service, { range: "7d", includeBots: false });
    expect(result.totals).toMatchObject({ requests: 150, pageviews: 50, botRequests: 30, bytes: 6000, visitors: 4 });
    expect(result.totals.errorRate).toBeCloseTo(10 / 150);
    expect(result.totals.avgResponseMs).toBe(Math.round(2500 / 150));
  });

  it("adds bots to requests when asked", async () => {
    const result = await getServiceAnalytics(a.service, { range: "7d", includeBots: true });
    expect(result.totals.requests).toBe(180);
    expect(result.series.reduce((sum, bar) => sum + bar.requests, 0)).toBe(180);
  });

  it("the series has one bucket per period, in order, with the data in the right bucket", async () => {
    const result = await getServiceAnalytics(a.service, { range: "24h", includeBots: false });
    expect(result.granularity).toBe("hour");
    expect(result.series).toHaveLength(24);
    expect(result.series.map((bar) => bar.t)).toEqual(rangeWindow("24h", new Date()).buckets);
    const byTime = new Map(result.series.map((bar) => [bar.t, bar]));
    expect(byTime.get(hoursAgo(1).toISOString())).toMatchObject({ requests: 100, pageviews: 40 });
    expect(byTime.get(hoursAgo(2).toISOString())).toMatchObject({ requests: 50, pageviews: 10 });
    expect(result.series.filter((bar) => bar.requests === 0).length).toBe(22);
  });

  it("longer ranges are daily and include older days, with daily visitor counts", async () => {
    const result = await getServiceAnalytics(a.service, { range: "30d", includeBots: false });
    expect(result.granularity).toBe("day");
    expect(result.series).toHaveLength(30);
    expect(result.totals.requests).toBe(220);
    const days = new Map(result.series.map((bar) => [bar.t.slice(0, 10), bar]));
    expect(days.get(dayOf(hoursAgo(1)))!.visitors).toBe(4);
    expect(days.get(dayOf(hoursAgo(24 * 10)))).toMatchObject({ requests: 70, visitors: 1 });
  });

  it("a shorter range leaves older traffic out", async () => {
    const result = await getServiceAnalytics(a.service, { range: "24h", includeBots: false });
    expect(result.totals.requests).toBe(150);
    expect(result.totals.visitors).toBe(4);
  });

  it("ranks countries by visitors and counts unknown ones separately", async () => {
    const result = await getServiceAnalytics(a.service, { range: "7d", includeBots: false });
    expect(result.countries).toEqual([
      { code: "NG", visitors: 2 },
      { code: "US", visitors: 1 },
    ]);
    expect(result.unknownCountryVisitors).toBe(1);
  });

  it("sums breakdown counts across hours, biggest first, only for this service", async () => {
    const result = await getServiceAnalytics(a.service, { range: "7d", includeBots: false });
    expect(result.top.page).toEqual([
      { key: "/", count: 40 },
      { key: "/pricing", count: 5 },
    ]);
    expect(result.top.browser).toEqual([{ key: "Chrome", count: 35 }]);
    expect(result.top.referrer).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("/secret");
  });

  it("reports how many domains point at the service", async () => {
    expect((await getServiceAnalytics(a.service, { range: "7d", includeBots: false })).domainCount).toBe(1);
  });

  it("is all zeros, not an error, for a service with no traffic", async () => {
    const quiet = await seedTestService(holder.db, "quiet");
    const result = await getServiceAnalytics(quiet.service, { range: "7d", includeBots: false });
    expect(result.totals).toMatchObject({ requests: 0, pageviews: 0, visitors: 0, errorRate: 0, avgResponseMs: 0 });
    expect(result.countries).toEqual([]);
    expect(result.series.every((bar) => bar.requests === 0)).toBe(true);
  });
});
