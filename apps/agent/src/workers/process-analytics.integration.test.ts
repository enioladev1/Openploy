import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb, seedTestService } from "@openploy/db/testing";

// The worker against a real (in-process) Postgres: the upserts that add to
// existing counts, the cursor, and retention can only be trusted if they run
// as actual SQL.
const holder = vi.hoisted(() => ({
  db: null as any,
  lines: [] as Array<{ timestamp: string; line: string }>,
}));
vi.mock("../db", () => ({
  get db() {
    return holder.db;
  },
}));
vi.mock("@openploy/crypto", () => ({ loadMasterKey: () => ({ version: 1, key: Buffer.alloc(32, 9) }) }));
vi.mock("@openploy/docker", () => ({
  readServiceLogsSince: async () => holder.lines,
}));
vi.mock("../traefik-acme", () => ({ getTraefikServiceName: () => "openploy_traefik" }));

const { analyticsBreakdown, analyticsHourly, analyticsVisitors, platformSettings } = await import("@openploy/db");
const { processAnalyticsJob } = await import("./process-analytics");
const { eq } = await import("drizzle-orm");

const UA_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

let seeded: Awaited<ReturnType<typeof seedTestService>>;
let settingsId: string;

function line(domainId: string, at: string, overrides: Record<string, unknown> = {}) {
  return {
    timestamp: at,
    line: JSON.stringify({
      ClientHost: "8.8.8.8",
      DownstreamContentSize: 100,
      DownstreamStatus: 200,
      Duration: 10_000_000,
      RequestHost: "a.example.com",
      RequestMethod: "GET",
      RequestPath: "/",
      RouterName: `router-${domainId}@file`,
      StartUTC: at,
      "request_User-Agent": UA_CHROME,
      "request_Accept": "text/html",
      ...overrides,
    }),
  };
}

beforeAll(async () => {
  holder.db = await createTestDb();
  seeded = await seedTestService(holder.db, "a");
  const [row] = await holder.db.insert(platformSettings).values({ analyticsEnabled: true }).returning();
  settingsId = row.id;
}, 120_000);

beforeEach(async () => {
  holder.lines = [];
  await holder.db.delete(analyticsHourly);
  await holder.db.delete(analyticsBreakdown);
  await holder.db.delete(analyticsVisitors);
  await holder.db
    .update(platformSettings)
    .set({ analyticsEnabled: true, analyticsLogCursor: "2026-12-19T09:00:00.000000000Z", analyticsLastPrunedAt: new Date(), analyticsRetentionDays: 90 })
    .where(eq(platformSettings.id, settingsId));
});

const readSettings = async () => (await holder.db.select().from(platformSettings))[0];

describe("processAnalyticsJob (real SQL)", () => {
  it("stores counts, one visitor with a country, and breakdowns - and moves the cursor", async () => {
    const id = seeded.domain.id;
    holder.lines = [
      line(id, "2026-12-19T10:15:30.1Z"),
      line(id, "2026-12-19T10:20:00.2Z", { RequestPath: "/pricing" }),
      line(id, "2026-12-19T10:21:00.3Z", { RequestPath: "/app.js", request_Accept: "*/*" }),
    ];
    await processAnalyticsJob();

    const [hour] = await holder.db.select().from(analyticsHourly);
    expect(hour).toMatchObject({ serviceId: seeded.service.id, requests: 3, pageviews: 2, botRequests: 0, bytes: 300 });
    expect(hour.bucket.toISOString()).toBe("2026-12-19T10:00:00.000Z");

    const visitors = await holder.db.select().from(analyticsVisitors);
    expect(visitors).toHaveLength(1);
    expect(visitors[0]).toMatchObject({ country: "US", day: "2026-12-19" });
    expect(visitors[0].hash).toMatch(/^[0-9a-f]{32}$/);

    const pages = (await holder.db.select().from(analyticsBreakdown)).filter((r: any) => r.dimension === "page");
    expect(pages.map((r: any) => [r.key, r.count]).sort()).toEqual([["/", 1], ["/pricing", 1]]);

    expect((await readSettings()).analyticsLogCursor).toBe("2026-12-19T10:21:00.300000000Z");
  });

  it("adds to existing rows on the next run and widens a visitor's first/last seen", async () => {
    const id = seeded.domain.id;
    holder.lines = [line(id, "2026-12-19T10:15:30Z")];
    await processAnalyticsJob();
    holder.lines = [line(id, "2026-12-19T10:15:30Z"), line(id, "2026-12-19T10:40:00Z"), line(id, "2026-12-19T10:50:00Z", { RequestPath: "/about" })];
    await processAnalyticsJob();

    const hours = await holder.db.select().from(analyticsHourly);
    expect(hours).toHaveLength(1);
    // The first line was already counted, so only the two newer ones are added.
    expect(hours[0]).toMatchObject({ requests: 3, pageviews: 3 });

    const visitors = await holder.db.select().from(analyticsVisitors);
    expect(visitors).toHaveLength(1);
    expect(visitors[0].firstSeen.toISOString()).toBe("2026-12-19T10:15:30.000Z");
    expect(visitors[0].lastSeen.toISOString()).toBe("2026-12-19T10:50:00.000Z");

    const home = (await holder.db.select().from(analyticsBreakdown)).find((r: any) => r.dimension === "page" && r.key === "/");
    expect(home.count).toBe(2);
  });

  it("running again on the same lines changes nothing", async () => {
    holder.lines = [line(seeded.domain.id, "2026-12-19T10:15:30Z")];
    await processAnalyticsJob();
    await processAnalyticsJob();
    await processAnalyticsJob();
    expect((await holder.db.select().from(analyticsHourly))[0]).toMatchObject({ requests: 1 });
  });

  it("counts bots on their own and keeps them out of visitors", async () => {
    holder.lines = [line(seeded.domain.id, "2026-12-19T10:15:30Z", { "request_User-Agent": "Googlebot/2.1" })];
    await processAnalyticsJob();
    expect((await holder.db.select().from(analyticsHourly))[0]).toMatchObject({ requests: 0, botRequests: 1 });
    expect(await holder.db.select().from(analyticsVisitors)).toHaveLength(0);
  });

  it("ignores a router that isn't one of this platform's domains", async () => {
    holder.lines = [line("018e5a3e-0000-7000-8000-00000000ffff", "2026-12-19T10:15:30Z")];
    await processAnalyticsJob();
    expect(await holder.db.select().from(analyticsHourly)).toHaveLength(0);
  });

  it("gives the same visitor the same mark within a day, and a different one the next day", async () => {
    const id = seeded.domain.id;
    holder.lines = [line(id, "2026-12-19T10:00:00Z"), line(id, "2026-12-19T22:00:00Z"), line(id, "2026-12-20T01:00:00Z")];
    await processAnalyticsJob();
    const visitors = await holder.db.select().from(analyticsVisitors);
    expect(visitors.map((v: any) => v.day).sort()).toEqual(["2026-12-19", "2026-12-20"]);
    expect(new Set(visitors.map((v: any) => v.hash)).size).toBe(2);
  });

  it("deletes data past the retention period and keeps the rest", async () => {
    const old = new Date(Date.now() - 100 * 24 * 3600_000);
    const recent = new Date(Date.now() - 2 * 24 * 3600_000);
    for (const date of [old, recent]) {
      date.setUTCMinutes(0, 0, 0);
      await holder.db.insert(analyticsHourly).values({ serviceId: seeded.service.id, bucket: date, requests: 1 });
      await holder.db.insert(analyticsBreakdown).values({ serviceId: seeded.service.id, bucket: date, dimension: "page", key: "/", count: 1 });
      await holder.db
        .insert(analyticsVisitors)
        .values({ serviceId: seeded.service.id, day: date.toISOString().slice(0, 10), hash: `h${date.getTime()}`, firstSeen: date, lastSeen: date });
    }
    await holder.db.update(platformSettings).set({ analyticsLastPrunedAt: null, analyticsEnabled: false }).where(eq(platformSettings.id, settingsId));

    await processAnalyticsJob();

    expect(await holder.db.select().from(analyticsHourly)).toHaveLength(1);
    expect(await holder.db.select().from(analyticsBreakdown)).toHaveLength(1);
    expect(await holder.db.select().from(analyticsVisitors)).toHaveLength(1);
    expect((await readSettings()).analyticsLastPrunedAt).not.toBeNull();
  });

  it("removes a service's analytics when the service is deleted", async () => {
    const other = await seedTestService(holder.db, "gone");
    await holder.db.insert(analyticsHourly).values({ serviceId: other.service.id, bucket: new Date(), requests: 1 });
    const { services } = await import("@openploy/db");
    await holder.db.delete(services).where(eq(services.id, other.service.id));
    expect(await holder.db.select().from(analyticsHourly)).toHaveLength(0);
  });
});
