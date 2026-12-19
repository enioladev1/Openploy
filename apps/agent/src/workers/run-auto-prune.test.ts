import { beforeEach, describe, expect, it, vi } from "vitest";

const summary = (images: number, containers: number, buildCache: number) => ({
  images: { totalCount: 0, activeCount: 0, totalBytes: images, reclaimableBytes: 0 },
  containers: { totalCount: 0, activeCount: 0, totalBytes: containers, reclaimableBytes: 0 },
  volumes: { totalCount: 0, activeCount: 0, totalBytes: 9999, reclaimableBytes: 0 },
  buildCache: { totalCount: 0, activeCount: 0, totalBytes: buildCache, reclaimableBytes: 0 },
});

const state = {
  settings: null as any,
  usage: [] as any[],
  updates: [] as any[],
  calls: [] as string[],
  failContainers: false,
};

vi.mock("../db", () => ({
  db: {
    query: { platformSettings: { findFirst: vi.fn(async () => state.settings) } },
    update: vi.fn(() => ({
      set: (values: any) => ({
        where: async () => {
          state.updates.push(values);
        },
      }),
    })),
  },
}));

vi.mock("@openploy/docker", () => ({
  getDiskUsage: vi.fn(async () => state.usage.shift()),
  pruneStoppedContainers: vi.fn(async (options: unknown) => {
    state.calls.push(`containers ${JSON.stringify(options)}`);
    if (state.failContainers) throw new Error("docker unreachable");
    return { reclaimedBytes: 0, count: 0 };
  }),
  pruneUnusedImages: vi.fn(async (options: { keepTags?: Set<string> }) => {
    // A Set doesn't serialize, so show the kept tags as a list.
    state.calls.push(`images ${JSON.stringify({ ...options, keepTags: [...(options.keepTags ?? [])] })}`);
    return { reclaimedBytes: 0, count: 0 };
  }),
  pruneBuildCache: vi.fn(async () => {
    state.calls.push("buildCache");
    return { reclaimedBytes: 0 };
  }),
}));

vi.mock("../rollback-images", () => ({
  getRollbackKeepTags: vi.fn(async () => new Set(["app-1:dep-2"])),
}));

vi.mock("./check-disk-usage", () => ({
  processCheckDiskUsageJob: vi.fn(async () => {
    state.calls.push("snapshot");
  }),
}));

const { processRunAutoPruneJob } = await import("./run-auto-prune");

function settings(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "settings-1",
    autoPruneContainers: true,
    autoPruneImages: true,
    autoPruneBuildCache: true,
    ...overrides,
  };
}

describe("processRunAutoPruneJob", () => {
  beforeEach(() => {
    state.settings = settings();
    state.usage = [summary(1000, 200, 3000), summary(400, 0, 500)];
    state.updates = [];
    state.calls = [];
    state.failContainers = false;
  });

  it("cleans each enabled target with a safety margin, then refreshes the disk snapshot", async () => {
    await processRunAutoPruneJob();

    expect(state.calls).toEqual([
      'containers {"olderThanSeconds":3600}',
      'images {"includeTagged":true,"minAgeSeconds":3600,"keepTags":["app-1:dep-2"]}',
      "buildCache",
      "snapshot",
    ]);
  });

  it("only cleans the targets that are switched on", async () => {
    state.settings = settings({ autoPruneContainers: false, autoPruneBuildCache: false });

    await processRunAutoPruneJob();

    expect(state.calls).toEqual(['images {"includeTagged":true,"minAgeSeconds":3600,"keepTags":["app-1:dep-2"]}', "snapshot"]);
  });

  it("records what was freed (volumes excluded) and that it succeeded", async () => {
    await processRunAutoPruneJob();

    // (1000 + 200 + 3000) - (400 + 0 + 500) = 3300; the 9999-byte volume total is never counted.
    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]).toMatchObject({
      autoPruneLastStatus: "success",
      autoPruneLastReclaimedBytes: 3300,
      autoPruneLastError: null,
    });
    expect(state.updates[0].autoPruneLastRunAt).toBeInstanceOf(Date);
  });

  it("keeps going after one step fails and reports the failure", async () => {
    state.failContainers = true;

    await processRunAutoPruneJob();

    expect(state.calls).toContain("buildCache");
    expect(state.updates[0]).toMatchObject({ autoPruneLastStatus: "failed", autoPruneLastError: "containers: docker unreachable" });
  });

  it("does nothing when there are no settings", async () => {
    state.settings = null;

    await processRunAutoPruneJob();

    expect(state.calls).toEqual([]);
    expect(state.updates).toEqual([]);
  });
});
