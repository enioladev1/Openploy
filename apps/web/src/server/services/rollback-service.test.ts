import { beforeEach, describe, expect, it, vi } from "vitest";

const SERVICE = "018e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d";
const ORG = "org-1";
const USER = "user-1";
const NOW = Date.now();
const hoursAgo = (hours: number) => new Date(NOW - hours * 3600_000);

const state = {
  settings: undefined as any,
  candidates: [] as any[],
  findFirstQueue: [] as any[],
  inFlight: false,
  inserted: [] as any[],
  audits: [] as any[],
  jobs: [] as Array<{ name: string; payload: unknown }>,
};

vi.mock("@openploy/db", () => ({
  deployments: { id: "d.id", serviceId: "d.serviceId", status: "d.status", imageTag: "d.imageTag", createdAt: "d.createdAt", idempotencyKey: "d.key", envSnapshot: "d.envSnapshot" },
  platformSettings: { id: "ps.id" },
}));
vi.mock("@openploy/queue", () => ({
  enqueueJob: vi.fn(async (name: string, payload: unknown) => {
    state.jobs.push({ name, payload });
  }),
}));
vi.mock("../audit", () => ({
  logAuditEvent: vi.fn(async (_tx: unknown, event: unknown) => {
    state.audits.push(event);
  }),
}));
vi.mock("./deployment-service", () => ({
  isServiceDeploying: vi.fn(async () => state.inFlight),
  withoutEnvSnapshot: (row: any) => {
    const { envSnapshot: _omit, ...rest } = row;
    return rest;
  },
}));
vi.mock("../db", () => ({
  db: {
    query: {
      platformSettings: { findFirst: vi.fn(async () => state.settings) },
      deployments: { findFirst: vi.fn(async () => state.findFirstQueue.shift()) },
    },
    select: vi.fn(() => ({ from: () => ({ where: async () => state.candidates }) })),
    transaction: vi.fn(async (callback: (tx: any) => Promise<unknown>) =>
      callback({
        insert: () => ({
          values: (values: any) => ({
            returning: async () => {
              const row = { id: "new-deployment", envSnapshot: null, ...values };
              state.inserted.push(row);
              return [row];
            },
          }),
        }),
      }),
    ),
  },
}));

const { getRollbackTargetImages, requestRollback } = await import("./rollback-service");

const service = (overrides: Record<string, unknown> = {}) =>
  ({ id: SERVICE, type: "application", currentDeploymentId: "d4", ...overrides }) as any;

const deployment = (id: string, imageTag: string, hours: number) => ({
  id,
  status: "success",
  imageTag,
  createdAt: hoursAgo(hours),
  finishedAt: hoursAgo(hours),
});

describe("rollback service", () => {
  beforeEach(() => {
    state.settings = { rollbackKeepVersions: 2, rollbackKeepDays: 14 };
    state.candidates = [deployment("d1", "img-1", 90), deployment("d2", "img-2", 60), deployment("d3", "img-3", 30), deployment("d4", "img-4", 5)];
    state.findFirstQueue = [];
    state.inFlight = false;
    state.inserted = [];
    state.audits = [];
    state.jobs = [];
  });

  describe("getRollbackTargetImages", () => {
    it("lists the newest earlier versions, without the running one", async () => {
      state.findFirstQueue = [{ imageTag: "img-4" }]; // the running deployment's image

      expect([...(await getRollbackTargetImages(service()))].sort()).toEqual(["img-2", "img-3"]);
    });

    it("offers nothing for a database or compose service", async () => {
      expect((await getRollbackTargetImages(service({ type: "database" }))).size).toBe(0);
      expect((await getRollbackTargetImages(service({ type: "compose" }))).size).toBe(0);
    });

    it("offers nothing when rollback is turned off", async () => {
      state.settings = { rollbackKeepVersions: 0, rollbackKeepDays: 14 };
      expect((await getRollbackTargetImages(service())).size).toBe(0);
    });
  });

  describe("requestRollback", () => {
    const target = (overrides: Record<string, unknown> = {}) => ({
      id: "d3",
      status: "success",
      imageTag: "img-3",
      commitSha: "abc1234",
      commitMessage: "fix",
      commitAuthor: "me",
      hasSavedVariables: true,
      ...overrides,
    });

    it("queues a new rollback deployment, audits it by name only, and hands the agent only an id", async () => {
      // 1: idempotency lookup, 2: the target, 3: the running deployment
      state.findFirstQueue = [undefined, target(), { imageTag: "img-4" }];

      const result = await requestRollback(ORG, service(), USER, "d3", "key-1");

      expect(state.inserted[0]).toMatchObject({
        serviceId: SERVICE,
        status: "queued",
        triggeredBy: "rollback",
        triggeredByUserId: USER,
        rollbackOfDeploymentId: "d3",
        commitSha: "abc1234",
      });
      expect(state.jobs).toEqual([{ name: "rollback-application", payload: { deploymentId: "new-deployment" } }]);
      expect(state.audits[0]).toMatchObject({
        organizationId: ORG,
        actorUserId: USER,
        action: "deployment.rollback",
        metadata: { rolledBackTo: "d3", restoresSavedVariables: true },
      });
      expect(result).not.toHaveProperty("envSnapshot");
    });

    it("returns the existing rollback for a repeated request instead of queueing another", async () => {
      state.findFirstQueue = [{ id: "already", envSnapshot: [{ key: "A" }], triggeredBy: "rollback" }];

      const result = await requestRollback(ORG, service(), USER, "d3", "key-1");

      expect(result).toMatchObject({ id: "already" });
      expect(result).not.toHaveProperty("envSnapshot");
      expect(state.jobs).toEqual([]);
    });

    it("refuses anything that isn't an application", async () => {
      await expect(requestRollback(ORG, service({ type: "compose" }), USER, "d3", "key-1")).rejects.toThrow(/Only applications/);
      expect(state.jobs).toEqual([]);
    });

    it("refuses while another deployment is running", async () => {
      state.findFirstQueue = [undefined, target()];
      state.inFlight = true;

      await expect(requestRollback(ORG, service(), USER, "d3", "key-1")).rejects.toThrow(/already running/);
      expect(state.jobs).toEqual([]);
    });

    it("refuses a version that has fallen out of the kept window", async () => {
      // d1 is older than the two newest earlier versions.
      state.findFirstQueue = [undefined, target({ id: "d1", imageTag: "img-1" }), { imageTag: "img-4" }];

      await expect(requestRollback(ORG, service(), USER, "d1", "key-1")).rejects.toThrow(/no longer be rolled back/);
      expect(state.jobs).toEqual([]);
    });

    it("refuses the version that is already running", async () => {
      state.findFirstQueue = [undefined, target({ id: "d4", imageTag: "img-4" }), { imageTag: "img-4" }];

      await expect(requestRollback(ORG, service(), USER, "d4", "key-1")).rejects.toThrow(/no longer be rolled back/);
    });

    it("refuses a deployment that isn't this service's (or doesn't exist)", async () => {
      state.findFirstQueue = [undefined, undefined];

      await expect(requestRollback(ORG, service(), USER, "someone-elses", "key-1")).rejects.toThrow(/not found/i);
      expect(state.jobs).toEqual([]);
    });
  });
});
