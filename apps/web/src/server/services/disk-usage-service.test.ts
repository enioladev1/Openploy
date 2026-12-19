import { beforeEach, describe, expect, it, vi } from "vitest";
import { JOB_RUN_AUTO_PRUNE } from "@openploy/shared";

const state = {
  existing: null as any,
  inserted: [] as any[],
  updates: [] as any[],
};

const enqueueJobMock = vi.fn(async () => "job-id");
const organizationId = "018e5a3e-0000-7000-8000-000000000099";
const actorUserId = "018e5a3e-0000-7000-8000-000000000001";

const platformSettingsTable = { id: "id-column" };

function makeTx() {
  return {
    insert: vi.fn((table: any) => ({
      values: (values: any) => {
        const row = { id: `new-${state.inserted.length}`, ...values };
        state.inserted.push({ table, values });
        return { returning: async () => [row] };
      },
    })),
    update: vi.fn((table: any) => ({
      set: (values: any) => ({
        where: async () => {
          state.updates.push({ table, values });
        },
      }),
    })),
  };
}

vi.mock("../db", () => ({
  db: {
    query: {
      platformSettings: { findFirst: vi.fn(async () => state.existing) },
      diskUsageSnapshots: { findFirst: vi.fn(async () => null) },
    },
    transaction: async (fn: any) => fn(makeTx()),
  },
}));

vi.mock("@openploy/db", () => ({
  auditLogs: { name: "audit-logs-table" },
  platformSettings: platformSettingsTable,
  diskUsageSnapshots: { checkedAt: "checked-at-column" },
}));

vi.mock("@openploy/queue", () => ({ enqueueJob: enqueueJobMock }));

const { getAutoPruneSettings, requestAutoPruneNow, updateAutoPruneSettings } = await import("./disk-usage-service");

const NOW = new Date(2026, 11, 19, 15, 30, 0);

function row(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "settings-1",
    autoPruneEnabled: true,
    autoPruneSchedule: "0 0 * * *",
    autoPruneImages: true,
    autoPruneContainers: true,
    autoPruneBuildCache: true,
    autoPruneNextRunAt: null,
    autoPruneLastRunAt: null,
    autoPruneLastStatus: null,
    autoPruneLastReclaimedBytes: null,
    autoPruneLastError: null,
    ...overrides,
  };
}

const input = { enabled: true, schedule: "0 0 * * *", images: true, containers: true, buildCache: true };

describe("getAutoPruneSettings", () => {
  beforeEach(() => {
    state.existing = null;
  });

  it("reports cleanup as on, daily at midnight, with everything ticked, when nothing was ever saved", async () => {
    const settings = await getAutoPruneSettings(NOW);

    expect(settings).toMatchObject({
      enabled: true,
      schedule: "0 0 * * *",
      images: true,
      containers: true,
      buildCache: true,
      nextRunAt: new Date(2026, 11, 20, 0, 0, 0),
      lastRunAt: null,
      lastStatus: null,
    });
    expect(settings.timeZone).toBeTruthy();
  });

  it("prefers the agent's stored due time, but only while it is still in the future", async () => {
    const stored = new Date(2026, 11, 22, 3, 0, 0);
    state.existing = row({ autoPruneSchedule: "0 3 * * *", autoPruneNextRunAt: stored });
    expect((await getAutoPruneSettings(NOW)).nextRunAt).toEqual(stored);

    state.existing = row({ autoPruneNextRunAt: new Date(2026, 11, 1, 0, 0, 0) });
    expect((await getAutoPruneSettings(NOW)).nextRunAt).toEqual(new Date(2026, 11, 20, 0, 0, 0));
  });

  it("has no next run while turned off, and passes the last run's outcome through", async () => {
    state.existing = row({
      autoPruneEnabled: false,
      autoPruneLastRunAt: new Date(2026, 11, 19, 0, 0, 5),
      autoPruneLastStatus: "success",
      autoPruneLastReclaimedBytes: 1234,
    });

    expect(await getAutoPruneSettings(NOW)).toMatchObject({
      enabled: false,
      nextRunAt: null,
      lastStatus: "success",
      lastReclaimedBytes: 1234,
    });
  });
});

describe("updateAutoPruneSettings", () => {
  beforeEach(() => {
    state.existing = row();
    state.inserted = [];
    state.updates = [];
    enqueueJobMock.mockClear();
  });

  it("saves the settings and records who changed them", async () => {
    await updateAutoPruneSettings(organizationId, actorUserId, { ...input, schedule: "0 3 * * *", images: false });

    expect(state.updates).toHaveLength(1);
    expect(state.updates[0].values).toMatchObject({
      autoPruneEnabled: true,
      autoPruneSchedule: "0 3 * * *",
      autoPruneImages: false,
      autoPruneContainers: true,
      autoPruneBuildCache: true,
    });
    const audit = state.inserted.find((entry) => entry.values.action === "platform_settings.update_auto_prune");
    expect(audit.values).toMatchObject({ organizationId, actorUserId, targetId: "settings-1" });
    expect(audit.values.metadata).toMatchObject({ schedule: "0 3 * * *", previous: { schedule: "0 0 * * *" } });
  });

  it("makes the agent work out a fresh due time when the schedule or the switch changed", async () => {
    await updateAutoPruneSettings(organizationId, actorUserId, { ...input, schedule: "0 3 * * *" });
    expect(state.updates[0].values.autoPruneNextRunAt).toBeNull();

    state.updates = [];
    await updateAutoPruneSettings(organizationId, actorUserId, { ...input, enabled: false });
    expect(state.updates[0].values.autoPruneNextRunAt).toBeNull();
  });

  it("keeps the due time when only the ticked items changed", async () => {
    await updateAutoPruneSettings(organizationId, actorUserId, { ...input, buildCache: false });

    expect(state.updates[0].values).not.toHaveProperty("autoPruneNextRunAt");
  });

  it("creates the settings row when there isn't one yet", async () => {
    state.existing = null;

    await updateAutoPruneSettings(organizationId, actorUserId, input);

    const created = state.inserted.find((entry) => entry.table === platformSettingsTable);
    expect(created.values).toMatchObject({ autoPruneEnabled: true, autoPruneSchedule: "0 0 * * *" });
  });
});

describe("requestAutoPruneNow", () => {
  it("queues the same job the schedule runs", async () => {
    await requestAutoPruneNow();

    expect(enqueueJobMock).toHaveBeenCalledWith(JOB_RUN_AUTO_PRUNE, {});
  });
});
