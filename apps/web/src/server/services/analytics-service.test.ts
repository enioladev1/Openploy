import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  existing: null as any,
  updates: [] as any[],
  inserts: [] as any[],
  audits: [] as any[],
  enqueued: [] as Array<{ name: string; data: unknown }>,
};

vi.mock("@openploy/db", () => ({
  analyticsBreakdown: {},
  analyticsHourly: {},
  analyticsVisitors: {},
  domains: {},
  platformSettings: { id: "id-col" },
}));
vi.mock("@openploy/queue", () => ({
  enqueueJob: async (name: string, data: unknown) => void state.enqueued.push({ name, data }),
}));
vi.mock("../audit", () => ({ logAuditEvent: async (_tx: unknown, event: any) => void state.audits.push(event) }));
vi.mock("../db", () => {
  const writer = {
    update: () => ({ set: (values: any) => ({ where: async () => void state.updates.push(values) }) }),
    insert: () => ({
      values: (values: any) => ({
        returning: async () => {
          state.inserts.push(values);
          return [{ id: "settings-new" }];
        },
      }),
    }),
  };
  return {
    db: {
      query: { platformSettings: { findFirst: async () => state.existing } },
      transaction: async (fn: any) => fn(writer),
    },
  };
});

const { getAnalyticsSettings, rangeWindow, updateAnalyticsSettings } = await import("./analytics-service");

beforeEach(() => {
  state.existing = { id: "settings-1", analyticsEnabled: false, analyticsRetentionDays: 90, analyticsLastRunAt: null, analyticsLastError: null };
  state.updates = [];
  state.inserts = [];
  state.audits = [];
  state.enqueued = [];
});

describe("getAnalyticsSettings", () => {
  it("defaults to off with 90 days when nothing is saved", async () => {
    state.existing = undefined;
    expect(await getAnalyticsSettings()).toEqual({ enabled: false, retentionDays: 90, lastRunAt: null, lastError: null });
  });
});

describe("updateAnalyticsSettings", () => {
  it("switching on saves it, starts collecting from now, audits, and queues the Traefik change", async () => {
    await updateAnalyticsSettings("org-1", "user-1", { enabled: true, retentionDays: 30 });
    expect(state.updates[0]).toEqual({
      analyticsEnabled: true,
      analyticsRetentionDays: 30,
      analyticsLogCursor: null,
      analyticsLastError: null,
    });
    expect(state.audits[0]).toMatchObject({
      action: "platform_settings.update_analytics",
      metadata: { previous: { enabled: false, retentionDays: 90 }, enabled: true, retentionDays: 30 },
    });
    expect(state.enqueued).toEqual([{ name: "apply-analytics-config", data: {} }]);
  });

  it("switching off queues the Traefik change too", async () => {
    state.existing.analyticsEnabled = true;
    await updateAnalyticsSettings("org-1", "user-1", { enabled: false, retentionDays: 90 });
    expect(state.enqueued).toHaveLength(1);
    expect(state.updates[0]).not.toHaveProperty("analyticsLogCursor");
  });

  it("a retention-only change doesn't restart Traefik", async () => {
    state.existing.analyticsEnabled = true;
    await updateAnalyticsSettings("org-1", "user-1", { enabled: true, retentionDays: 14 });
    expect(state.enqueued).toHaveLength(0);
    expect(state.updates[0]).toEqual({ analyticsEnabled: true, analyticsRetentionDays: 14 });
  });

  it("saving the same setting again doesn't restart Traefik", async () => {
    await updateAnalyticsSettings("org-1", "user-1", { enabled: false, retentionDays: 90 });
    expect(state.enqueued).toHaveLength(0);
  });

  it("creates the settings row if there isn't one yet", async () => {
    state.existing = undefined;
    await updateAnalyticsSettings("org-1", "user-1", { enabled: true, retentionDays: 90 });
    expect(state.inserts).toHaveLength(1);
    expect(state.audits[0].targetId).toBe("settings-new");
  });
});

describe("rangeWindow", () => {
  const now = new Date("2026-12-19T10:42:17.000Z");

  it("24h is 24 hourly buckets ending with the current hour", () => {
    const window = rangeWindow("24h", now);
    expect(window.granularity).toBe("hour");
    expect(window.buckets).toHaveLength(24);
    expect(window.buckets.at(-1)).toBe("2026-12-19T10:00:00.000Z");
    expect(window.buckets[0]).toBe("2026-12-18T11:00:00.000Z");
    expect(window.since.toISOString()).toBe(window.buckets[0]);
  });

  it("7d stays hourly", () => {
    const window = rangeWindow("7d", now);
    expect(window.granularity).toBe("hour");
    expect(window.buckets).toHaveLength(168);
  });

  it("30d and 90d are daily buckets ending today", () => {
    const month = rangeWindow("30d", now);
    expect(month.granularity).toBe("day");
    expect(month.buckets).toHaveLength(30);
    expect(month.buckets.at(-1)).toBe("2026-12-19T00:00:00.000Z");
    expect(month.buckets[0]).toBe("2026-11-20T00:00:00.000Z");
    expect(rangeWindow("90d", now).buckets).toHaveLength(90);
  });
});
