import { describe, expect, it, vi } from "vitest";

const state = {
  statsRows: [] as Array<Record<string, number>>,
  overviewRows: [] as Array<{ id: string; runtimeStatus: string }>,
  inFlight: new Set<string>(),
};

function chain(): Record<string, unknown> {
  const link: Record<string, unknown> = {
    select: () => link,
    from: () => link,
    leftJoin: () => link,
    innerJoin: () => link,
    where: () => link,
    orderBy: async () => state.overviewRows,
    then: (resolve: (value: unknown) => void) => resolve(state.statsRows),
  };
  return link;
}

vi.mock("../db", () => ({ db: chain() }));
vi.mock("./in-flight-deployments", () => ({ getInFlightServiceIds: vi.fn(async () => state.inFlight) }));

const { getDashboardStats, getServiceOverview } = await import("./dashboard-service");

describe("getDashboardStats", () => {
  it("defaults every count to 0 for an org with no projects", async () => {
    state.statsRows = [];
    const stats = await getDashboardStats("org-1");
    expect(stats).toEqual({
      projectCount: 0,
      applicationCount: 0,
      databaseCount: 0,
      composeCount: 0,
      serviceCount: 0,
      runningCount: 0,
    });
  });

  it("sums application/database/compose counts into serviceCount", async () => {
    state.statsRows = [{ projectCount: 3, applicationCount: 2, databaseCount: 1, composeCount: 1, runningCount: 2 }];
    const stats = await getDashboardStats("org-1");
    expect(stats.serviceCount).toBe(4);
    expect(stats.projectCount).toBe(3);
    expect(stats.runningCount).toBe(2);
  });
});

describe("getServiceOverview", () => {
  it("returns an empty list for an org with no services", async () => {
    state.overviewRows = [];
    state.inFlight = new Set();
    expect(await getServiceOverview("org-1")).toEqual([]);
  });

  it("flags services whose latest deployment is still in flight", async () => {
    state.overviewRows = [
      { id: "svc-1", runtimeStatus: "running" },
      { id: "svc-2", runtimeStatus: "unknown" },
    ];
    state.inFlight = new Set(["svc-2"]);
    expect(await getServiceOverview("org-1")).toEqual([
      { id: "svc-1", runtimeStatus: "running", isDeploying: false },
      { id: "svc-2", runtimeStatus: "unknown", isDeploying: true },
    ]);
  });
});
