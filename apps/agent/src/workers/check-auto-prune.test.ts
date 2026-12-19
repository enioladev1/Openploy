import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  settings: null as any,
  updates: [] as any[],
  claimRows: [{ id: "settings-1" }] as any[],
  enqueued: [] as Array<{ name: string; data: unknown }>,
};

vi.mock("../db", () => ({
  db: {
    query: { platformSettings: { findFirst: vi.fn(async () => state.settings) } },
    update: vi.fn(() => ({
      set: (values: any) => ({
        where: () => {
          state.updates.push(values);
          // Both shapes the worker uses: awaited directly, or chained into .returning().
          return { returning: async () => state.claimRows, then: (resolve: any) => resolve(undefined) };
        },
      }),
    })),
  },
}));

vi.mock("@openploy/queue", () => ({
  enqueueJob: vi.fn(async (name: string, data: unknown) => {
    state.enqueued.push({ name, data });
  }),
}));

const { processCheckAutoPruneJob } = await import("./check-auto-prune");

// Local time, so the expectations hold in whatever time zone the tests run in.
const NOW = new Date(2026, 11, 19, 15, 30, 0);
const NEXT_MIDNIGHT = new Date(2026, 11, 20, 0, 0, 0);

function settings(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "settings-1",
    autoPruneEnabled: true,
    autoPruneSchedule: "0 0 * * *",
    autoPruneNextRunAt: new Date(2026, 11, 20, 0, 0, 0),
    ...overrides,
  };
}

describe("processCheckAutoPruneJob", () => {
  beforeEach(() => {
    state.settings = settings();
    state.updates = [];
    state.claimRows = [{ id: "settings-1" }];
    state.enqueued = [];
  });

  it("does nothing without settings, or when turned off", async () => {
    state.settings = null;
    await processCheckAutoPruneJob(NOW);
    state.settings = settings({ autoPruneEnabled: false });
    await processCheckAutoPruneJob(NOW);

    expect(state.updates).toEqual([]);
    expect(state.enqueued).toEqual([]);
  });

  it("works out the first due time from now instead of running right away", async () => {
    state.settings = settings({ autoPruneNextRunAt: null });

    await processCheckAutoPruneJob(NOW);

    expect(state.updates).toEqual([{ autoPruneNextRunAt: NEXT_MIDNIGHT }]);
    expect(state.enqueued).toEqual([]);
  });

  it("waits until the due time", async () => {
    await processCheckAutoPruneJob(NOW);

    expect(state.updates).toEqual([]);
    expect(state.enqueued).toEqual([]);
  });

  it("runs once it is due, and moves the due time to the next scheduled slot", async () => {
    state.settings = settings({ autoPruneNextRunAt: new Date(2026, 11, 19, 0, 0, 0) });

    await processCheckAutoPruneJob(NOW);

    expect(state.updates).toEqual([{ autoPruneNextRunAt: NEXT_MIDNIGHT }]);
    expect(state.enqueued).toEqual([{ name: "run-auto-prune", data: {} }]);
  });

  it("runs only once when it was due for days (agent was down)", async () => {
    state.settings = settings({ autoPruneNextRunAt: new Date(2026, 11, 10, 0, 0, 0) });

    await processCheckAutoPruneJob(NOW);

    expect(state.enqueued).toHaveLength(1);
    expect(state.updates).toEqual([{ autoPruneNextRunAt: NEXT_MIDNIGHT }]);
  });

  it("does not run when another tick already claimed this slot", async () => {
    state.settings = settings({ autoPruneNextRunAt: new Date(2026, 11, 19, 0, 0, 0) });
    state.claimRows = [];

    await processCheckAutoPruneJob(NOW);

    expect(state.enqueued).toEqual([]);
  });

  it("ignores a malformed schedule instead of failing the tick", async () => {
    state.settings = settings({ autoPruneSchedule: "whenever" });

    await expect(processCheckAutoPruneJob(NOW)).resolves.toBeUndefined();
    expect(state.enqueued).toEqual([]);
  });
});
