import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  settings: undefined as any,
  candidates: [] as any[],
  running: [] as any[],
  currentRows: [] as any[],
};

const DEPLOYMENTS = { id: "d.id", serviceId: "d.serviceId", status: "d.status", imageTag: "d.imageTag", createdAt: "d.createdAt", finishedAt: "d.finishedAt", __t: "deployments" };
const SERVICES = { id: "s.id", currentDeploymentId: "s.current", __t: "services" };

vi.mock("@openploy/db", () => ({ deployments: DEPLOYMENTS, services: SERVICES }));

// select(...).from(table).where(...): which array comes back depends on the
// table, and for deployments on whether it's the candidate or the "current" lookup.
let deploymentSelects = 0;
vi.mock("./db", () => ({
  db: {
    query: { platformSettings: { findFirst: vi.fn(async () => state.settings) } },
    select: vi.fn(() => ({
      from: (table: { __t: string }) => ({
        where: async () => {
          if (table.__t === "services") return state.running;
          deploymentSelects += 1;
          return deploymentSelects % 2 === 1 ? state.candidates : state.currentRows;
        },
      }),
    })),
  },
}));

const { getRollbackKeepTags } = await import("./rollback-images");

const NOW = new Date("2026-06-20T12:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3600_000);
const row = (id: string, serviceId: string, imageTag: string, hours: number) => ({
  id,
  serviceId,
  status: "success",
  imageTag,
  createdAt: hoursAgo(hours),
  finishedAt: hoursAgo(hours),
});

describe("getRollbackKeepTags", () => {
  beforeEach(() => {
    deploymentSelects = 0;
    state.settings = { rollbackKeepVersions: 2, rollbackKeepDays: 14 };
    state.candidates = [];
    state.running = [];
    state.currentRows = [];
  });

  it("keeps the newest earlier versions of each app, not its running one, and nothing older", async () => {
    state.candidates = [
      row("a1", "svc-a", "a:1", 100),
      row("a2", "svc-a", "a:2", 80),
      row("a3", "svc-a", "a:3", 60),
      row("a4", "svc-a", "a:4", 10), // running
      row("b1", "svc-b", "b:1", 50),
    ];
    state.running = [
      { id: "svc-a", currentDeploymentId: "a4" },
      { id: "svc-b", currentDeploymentId: null },
    ];
    state.currentRows = [{ id: "a4", imageTag: "a:4" }];

    const keep = await getRollbackKeepTags(NOW);

    expect([...keep].sort()).toEqual(["a:2", "a:3", "b:1"]);
  });

  it("keeps nothing when rollback is turned off", async () => {
    state.settings = { rollbackKeepVersions: 0, rollbackKeepDays: 14 };
    state.candidates = [row("a1", "svc-a", "a:1", 5)];

    expect((await getRollbackKeepTags(NOW)).size).toBe(0);
  });

  it("uses the defaults before any settings row exists", async () => {
    state.settings = undefined;
    state.candidates = [row("a1", "svc-a", "a:1", 5), row("a2", "svc-a", "a:2", 4), row("a3", "svc-a", "a:3", 3), row("a4", "svc-a", "a:4", 2)];

    expect([...(await getRollbackKeepTags(NOW))].sort()).toEqual(["a:2", "a:3", "a:4"]);
  });
});
