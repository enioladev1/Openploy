import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  service: { id: "svc-1", type: "application" } as any,
  appRow: { cpuLimit: 2, memoryLimitMb: 1024 } as any,
  composeRow: { cpuLimit: null, memoryLimitMb: 512 } as any,
  targets: { kind: "single", name: "app-svc-1" } as any,
  limitCalls: [] as Array<{ name: string; limits: unknown }>,
  enqueued: [] as Array<{ name: string; data: unknown; options: unknown }>,
};

vi.mock("../db", () => ({
  db: {
    query: {
      services: { findFirst: async () => state.service },
      applicationServices: { findFirst: async () => state.appRow },
      databaseServices: { findFirst: async () => null },
      composeServices: { findFirst: async () => state.composeRow },
    },
  },
}));

vi.mock("@openploy/db", () => ({
  applicationServices: { serviceId: "a" },
  databaseServices: { serviceId: "d" },
  composeServices: { serviceId: "c" },
  services: { id: "s" },
}));

vi.mock("../service-targets", () => ({ resolveServiceTargets: async () => state.targets }));

vi.mock("@openploy/docker", () => ({
  setServiceResourceLimits: async (name: string, limits: unknown) => {
    state.limitCalls.push({ name, limits });
    return true;
  },
}));

vi.mock("@openploy/queue", () => ({
  enqueueJob: async (name: string, data: unknown, options: unknown) => void state.enqueued.push({ name, data, options }),
}));

const { processUpdateServiceResourcesJob } = await import("./update-service-resources");

beforeEach(() => {
  state.service = { id: "svc-1", type: "application" };
  state.targets = { kind: "single", name: "app-svc-1" };
  state.limitCalls = [];
  state.enqueued = [];
});

describe("processUpdateServiceResourcesJob", () => {
  it("applies the limits saved in the database, not anything from the job", async () => {
    await processUpdateServiceResourcesJob({ serviceId: "svc-1" });
    expect(state.limitCalls).toEqual([{ name: "app-svc-1", limits: { cpuLimit: 2, memoryLimitMb: 1024 } }]);
  });

  it("re-checks the run state after the restart", async () => {
    await processUpdateServiceResourcesJob({ serviceId: "svc-1" });
    expect(state.enqueued).toEqual([
      {
        name: "check-service-run-state",
        data: { serviceId: "svc-1", serviceName: "app-svc-1", attempt: 1 },
        options: { startAfterSeconds: 10 },
      },
    ]);
  });

  it("gives every container of a compose stack the same cap, one after another", async () => {
    state.service = { id: "svc-1", type: "compose" };
    state.targets = { kind: "stack", names: ["stack-svc-1_web", "stack-svc-1_db"], primary: "stack-svc-1_web" };
    await processUpdateServiceResourcesJob({ serviceId: "svc-1" });
    expect(state.limitCalls.map((c) => c.name)).toEqual(["stack-svc-1_web", "stack-svc-1_db"]);
    expect(state.limitCalls.every((c) => JSON.stringify(c.limits) === JSON.stringify({ cpuLimit: null, memoryLimitMb: 512 }))).toBe(true);
  });

  it("does nothing for a service that was never deployed", async () => {
    state.targets = { kind: "none" };
    await processUpdateServiceResourcesJob({ serviceId: "svc-1" });
    expect(state.limitCalls).toHaveLength(0);
    expect(state.enqueued).toHaveLength(0);
  });

  it("does nothing for a service that no longer exists", async () => {
    state.service = undefined;
    await processUpdateServiceResourcesJob({ serviceId: "svc-1" });
    expect(state.limitCalls).toHaveLength(0);
  });
});
