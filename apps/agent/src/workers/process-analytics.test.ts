import { beforeEach, describe, expect, it, vi } from "vitest";

const DOMAIN_ID = "018e5a3e-0000-7000-8000-0000000000d1";
const SERVICE_ID = "018e5a3e-0000-7000-8000-0000000000a1";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36";

const state = {
  settings: null as any,
  logLines: [] as Array<{ timestamp: string; line: string }> | null,
  knownDomains: [{ id: DOMAIN_ID, serviceId: SERVICE_ID }] as Array<{ id: string; serviceId: string }>,
  inserted: [] as Array<{ table: string; rows: any[] }>,
  settingsUpdates: [] as any[],
  deletes: [] as string[],
  readSince: [] as number[],
  failOnInsert: false,
};

const tables = vi.hoisted(() => ({
  analyticsHourly: { name: "hourly", serviceId: "s", bucket: "b" },
  analyticsBreakdown: { name: "breakdown", serviceId: "s", bucket: "b", dimension: "d", key: "k" },
  analyticsVisitors: { name: "visitors", serviceId: "s", day: "day", hash: "h" },
  domains: { id: "id" },
  platformSettings: { id: "id" },
}));

vi.mock("@openploy/db", () => tables);
vi.mock("drizzle-orm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("drizzle-orm")>()),
  sql: () => "sql",
}));
vi.mock("@openploy/crypto", () => ({ loadMasterKey: () => ({ version: 1, key: Buffer.alloc(32, 7) }) }));
vi.mock("@openploy/docker", () => ({
  readServiceLogsSince: async (_name: string, since: number) => {
    state.readSince.push(since);
    return state.logLines;
  },
}));
vi.mock("../traefik-acme", () => ({ getTraefikServiceName: () => "openploy_traefik" }));

function insertBuilder(table: { name: string }) {
  return {
    values: (rows: any[]) => ({
      onConflictDoUpdate: async () => {
        if (state.failOnInsert) throw new Error("db down");
        state.inserted.push({ table: table.name, rows });
      },
    }),
  };
}

vi.mock("../db", () => {
  const tx = {
    insert: (table: any) => insertBuilder(table),
    update: () => ({ set: (values: any) => ({ where: async () => void state.settingsUpdates.push(values) }) }),
  };
  return {
    db: {
      query: {
        platformSettings: { findFirst: async () => state.settings },
        domains: { findMany: async () => state.knownDomains },
      },
      update: () => ({ set: (values: any) => ({ where: async () => void state.settingsUpdates.push(values) }) }),
      delete: (table: any) => ({ where: async () => void state.deletes.push(table.name) }),
      transaction: async (fn: any) => fn(tx),
    },
  };
});

const { normalizeDockerTimestamp, processAnalyticsJob } = await import("./process-analytics");

function request(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    ClientHost: "8.8.8.8",
    DownstreamContentSize: 100,
    DownstreamStatus: 200,
    Duration: 10_000_000,
    RequestHost: "app.example.com",
    RequestMethod: "GET",
    RequestPath: "/",
    RouterName: `router-${DOMAIN_ID}@file`,
    StartUTC: "2026-12-19T10:15:30Z",
    "request_User-Agent": UA,
    "request_Accept": "text/html",
    ...overrides,
  });
}

function settings(overrides: Record<string, unknown> = {}) {
  return {
    id: "settings-1",
    analyticsEnabled: true,
    analyticsRetentionDays: 90,
    analyticsLogCursor: "2026-12-19T10:00:00.000000000Z",
    analyticsLastPrunedAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  state.settings = settings();
  state.logLines = [];
  state.knownDomains = [{ id: DOMAIN_ID, serviceId: SERVICE_ID }];
  state.inserted = [];
  state.settingsUpdates = [];
  state.deletes = [];
  state.readSince = [];
  state.failOnInsert = false;
});

describe("normalizeDockerTimestamp", () => {
  it("pads the fraction so string order is time order", () => {
    expect(normalizeDockerTimestamp("2026-12-19T10:00:00.5Z")).toBe("2026-12-19T10:00:00.500000000Z");
    expect(normalizeDockerTimestamp("2026-12-19T10:00:00Z")).toBe("2026-12-19T10:00:00.000000000Z");
    expect(normalizeDockerTimestamp("2026-12-19T10:00:00.123456789Z")).toBe("2026-12-19T10:00:00.123456789Z");
    expect(normalizeDockerTimestamp("2026-12-19T10:00:00.12Z")! < normalizeDockerTimestamp("2026-12-19T10:00:00.5Z")!).toBe(true);
  });

  it("rejects anything that isn't a Docker timestamp", () => {
    expect(normalizeDockerTimestamp("nonsense")).toBeNull();
    expect(normalizeDockerTimestamp("2026-12-19 10:00:00")).toBeNull();
  });
});

describe("processAnalyticsJob", () => {
  it("does nothing when there is no settings row", async () => {
    state.settings = undefined;
    await processAnalyticsJob();
    expect(state.readSince).toHaveLength(0);
  });

  it("does not read the log when analytics is off", async () => {
    state.settings = settings({ analyticsEnabled: false });
    await processAnalyticsJob();
    expect(state.readSince).toHaveLength(0);
    expect(state.inserted).toHaveLength(0);
  });

  it("starts from now the first time, instead of replaying old log", async () => {
    state.settings = settings({ analyticsLogCursor: null });
    await processAnalyticsJob();
    expect(state.readSince).toHaveLength(0);
    expect(state.settingsUpdates[0].analyticsLogCursor).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{9}Z$/);
  });

  it("counts new requests and saves the cursor together with them", async () => {
    state.logLines = [
      { timestamp: "2026-12-19T10:15:30.1Z", line: request() },
      { timestamp: "2026-12-19T10:15:31.2Z", line: request({ RequestPath: "/pricing" }) },
    ];
    await processAnalyticsJob();

    const hourly = state.inserted.find((i) => i.table === "hourly")!.rows;
    expect(hourly).toHaveLength(1);
    expect(hourly[0]).toMatchObject({ serviceId: SERVICE_ID, requests: 2, pageviews: 2 });
    expect(state.inserted.find((i) => i.table === "visitors")!.rows[0]).toMatchObject({ serviceId: SERVICE_ID, country: "US" });
    expect(state.inserted.find((i) => i.table === "breakdown")!.rows.length).toBeGreaterThan(0);
    expect(state.settingsUpdates.at(-1)).toMatchObject({ analyticsLogCursor: "2026-12-19T10:15:31.200000000Z", analyticsLastError: null });
  });

  it("resumes from the cursor's second and skips lines it already counted", async () => {
    state.settings = settings({ analyticsLogCursor: "2026-12-19T10:15:30.500000000Z" });
    state.logLines = [
      { timestamp: "2026-12-19T10:15:30.1Z", line: request({ RequestPath: "/old" }) },
      { timestamp: "2026-12-19T10:15:30.5Z", line: request({ RequestPath: "/same-as-cursor" }) },
      { timestamp: "2026-12-19T10:15:30.6Z", line: request({ RequestPath: "/new" }) },
    ];
    await processAnalyticsJob();

    expect(state.readSince).toEqual([Math.floor(new Date("2026-12-19T10:15:30.500Z").getTime() / 1000)]);
    const pages = state.inserted.find((i) => i.table === "breakdown")!.rows.filter((r) => r.dimension === "page");
    expect(pages.map((r) => r.key)).toEqual(["/new"]);
  });

  it("ignores domains it doesn't know, and Traefik's own log lines", async () => {
    state.knownDomains = [];
    state.logLines = [
      { timestamp: "2026-12-19T10:15:30Z", line: request() },
      { timestamp: "2026-12-19T10:15:31Z", line: 'time="2026-12-19T10:15:31Z" level=info msg="Configuration loaded"' },
    ];
    await processAnalyticsJob();
    expect(state.inserted.find((i) => i.table === "hourly")?.rows ?? []).toHaveLength(0);
    // The cursor still moves past everything it read.
    expect(state.settingsUpdates.at(-1).analyticsLogCursor).toBe("2026-12-19T10:15:31.000000000Z");
  });

  it("tries again later when Traefik isn't running", async () => {
    state.logLines = null;
    await processAnalyticsJob();
    expect(state.inserted).toHaveLength(0);
    expect(state.settingsUpdates).toHaveLength(0);
  });

  it("keeps the cursor where it was, and records the error, if saving fails", async () => {
    state.logLines = [{ timestamp: "2026-12-19T10:15:30Z", line: request() }];
    state.failOnInsert = true;
    await expect(processAnalyticsJob()).rejects.toThrow("db down");
    expect(state.settingsUpdates.some((u) => "analyticsLogCursor" in u)).toBe(false);
    expect(state.settingsUpdates.at(-1)).toEqual({ analyticsLastError: "db down" });
  });

  it("never stores an IP address or user agent", async () => {
    state.logLines = [{ timestamp: "2026-12-19T10:15:30Z", line: request() }];
    await processAnalyticsJob();
    const everything = JSON.stringify(state.inserted);
    expect(everything).not.toContain("8.8.8.8");
    expect(everything).not.toContain("Macintosh");
  });
});

describe("retention", () => {
  it("removes data older than the retention period once an hour, even when analytics is off", async () => {
    state.settings = settings({ analyticsEnabled: false, analyticsLastPrunedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) });
    await processAnalyticsJob();
    expect(state.deletes.sort()).toEqual(["breakdown", "hourly", "visitors"]);
    expect(state.settingsUpdates[0]).toHaveProperty("analyticsLastPrunedAt");
  });

  it("doesn't prune again within the hour", async () => {
    await processAnalyticsJob();
    expect(state.deletes).toHaveLength(0);
  });
});
