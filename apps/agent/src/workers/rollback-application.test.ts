import { beforeEach, describe, expect, it, vi } from "vitest";

const SERVICE = "018e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d";
const TARGET_ID = "118e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d";
const NEW_ID = "218e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d";
const IMAGE = `127.0.0.1:5000/app-${SERVICE}:${TARGET_ID}`;

const state = {
  rows: {} as Record<string, any>,
  appService: null as any,
  updates: [] as Array<{ table: string; values: any }>,
  logLines: [] as string[],
  createdService: null as any,
  canceled: false,
  createFails: null as string | null,
  currentEnv: { runtime: { FROM: "current" }, secretValues: [] as string[], runtimeSnapshot: [] as any[] },
  restored: { runtime: { FROM: "snapshot" }, secretValues: ["s3cret"] },
  notifications: [] as string[],
};

vi.mock("@openploy/db", () => ({
  applicationServices: { serviceId: "as.serviceId" },
  deployments: { id: "d.id", status: "d.status", __t: "deployments" },
  services: { id: "s.id", __t: "services" },
}));

vi.mock("../db", () => ({
  db: {
    query: {
      deployments: { findFirst: vi.fn(async () => undefined) },
      applicationServices: { findFirst: vi.fn(async () => state.appService) },
    },
    update: vi.fn((table: { __t: string }) => ({
      set: (values: any) => ({
        where: () => {
          const result = (async () => {
            state.updates.push({ table: table.__t, values });
            if (table.__t === "deployments") {
              if (values.status === "building") {
                if (state.rows[NEW_ID].status !== "queued") return [];
                state.rows[NEW_ID] = { ...state.rows[NEW_ID], ...values };
                return [state.rows[NEW_ID]];
              }
              state.rows[NEW_ID] = { ...state.rows[NEW_ID], ...values };
            }
            return [];
          })();
          return Object.assign(result, { returning: () => result });
        },
      }),
    })),
  },
}));

vi.mock("../deployment-cancellation", () => ({ isDeploymentCanceled: vi.fn(async () => state.canceled) }));
vi.mock("../env-vars", () => ({
  loadDecryptedEnvVars: vi.fn(async () => state.currentEnv),
  loadEnvVarsFromSnapshot: vi.fn(async () => state.restored),
}));
vi.mock("../log-writer", () => ({
  createLogWriter: vi.fn(() => ({
    write: vi.fn(async (_stream: string, line: string) => {
      state.logLines.push(line);
    }),
  })),
}));
vi.mock("../redact", () => ({ buildRedactor: vi.fn(() => (line: string) => line) }));
vi.mock("../notifications", () => ({
  notifyServiceEvent: vi.fn(async (_id: string, event: string) => {
    state.notifications.push(event);
  }),
}));
vi.mock("../service-lifecycle", () => ({
  finalizeServiceRunState: vi.fn(async () => "running"),
  resolveRuntimeStatusChangedAt: vi.fn(async () => new Date()),
}));
vi.mock("../traefik-sync", () => ({ syncDomainsForService: vi.fn(async () => {}) }));
vi.mock("@openploy/docker", () => ({
  createOrUpdateService: vi.fn(async (spec: any) => {
    if (state.createFails) throw new Error(state.createFails);
    state.createdService = spec;
    return { id: "swarm-1" };
  }),
}));

const { db } = await import("../db");
const { processRollbackApplicationJob } = await import("./rollback-application");

const validSnapshot = [{ key: "A", isSecret: true, valueEncrypted: "{}", referencesServiceId: null, referencesField: null }];

function setup(overrides: { rollback?: Record<string, unknown>; target?: Record<string, unknown> | null } = {}) {
  state.rows[NEW_ID] = {
    id: NEW_ID,
    serviceId: SERVICE,
    status: "queued",
    triggeredBy: "rollback",
    rollbackOfDeploymentId: TARGET_ID,
    ...overrides.rollback,
  };
  state.rows[TARGET_ID] =
    overrides.target === null
      ? undefined
      : {
          id: TARGET_ID,
          serviceId: SERVICE,
          status: "success",
          imageTag: IMAGE,
          commitSha: "abcdef1234",
          commitMessage: "msg",
          commitAuthor: "me",
          finishedAt: new Date("2026-06-01T00:00:00Z"),
          envSnapshot: validSnapshot,
          ...overrides.target,
        };
  (db.query.deployments.findFirst as any).mockImplementation(async () => undefined);
  let call = 0;
  (db.query.deployments.findFirst as any).mockImplementation(async () => {
    call += 1;
    // 1st: the new deployment, 2nd: the target; later calls are the cancel check.
    if (call === 1) return state.rows[NEW_ID];
    if (call === 2) return state.rows[TARGET_ID];
    return state.canceled ? { ...state.rows[NEW_ID], status: "canceled" } : state.rows[NEW_ID];
  });
}

describe("processRollbackApplicationJob", () => {
  beforeEach(() => {
    state.rows = {};
    state.appService = { serviceId: SERVICE, cpuLimit: 1, memoryLimitMb: 512 };
    state.updates = [];
    state.logLines = [];
    state.createdService = null;
    state.canceled = false;
    state.createFails = null;
    state.notifications = [];
  });

  it("redeploys the old image with the variables saved with it, and records what now runs", async () => {
    setup();

    await processRollbackApplicationJob({ deploymentId: NEW_ID });

    expect(state.createdService).toMatchObject({ name: `app-${SERVICE}`, image: IMAGE, env: { FROM: "snapshot" } });
    expect(state.rows[NEW_ID]).toMatchObject({ status: "success", imageTag: IMAGE, commitSha: "abcdef1234" });
    expect(state.updates.some((u) => u.table === "services" && u.values.currentDeploymentId === NEW_ID)).toBe(true);
    expect(state.notifications).toEqual(["deployment_success"]);
  });

  it("uses the current variables, and says so, when the old version has no saved ones", async () => {
    setup({ target: { envSnapshot: null } });

    await processRollbackApplicationJob({ deploymentId: NEW_ID });

    expect(state.createdService.env).toEqual({ FROM: "current" });
    expect(state.logLines.some((line) => line.includes("no saved variables"))).toBe(true);
  });

  it("refuses an unreadable snapshot instead of running with different variables", async () => {
    setup({ target: { envSnapshot: [{ key: 123 }] } });

    await processRollbackApplicationJob({ deploymentId: NEW_ID });

    expect(state.createdService).toBeNull();
    expect(state.rows[NEW_ID]).toMatchObject({ status: "failed" });
  });

  it.each([
    ["is not a rollback deployment", { rollback: { triggeredBy: "manual" } }],
    ["has no deployment to restore", { rollback: { rollbackOfDeploymentId: null } }],
    ["targets a deployment that doesn't exist", { target: null }],
    ["targets another service's deployment", { target: { serviceId: "318e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d" } }],
    ["targets a deployment that failed", { target: { status: "failed" } }],
    ["targets a deployment with no image", { target: { imageTag: null } }],
    ["names an image that isn't this service's", { target: { imageTag: "evil.example.com/other:latest" } }],
  ])("fails without touching the service when the job %s", async (_label, overrides) => {
    setup(overrides as any);

    await processRollbackApplicationJob({ deploymentId: NEW_ID });

    expect(state.createdService).toBeNull();
    expect(state.rows[NEW_ID]).toMatchObject({ status: "failed" });
    // The running app is not marked failed for a rollback that never started.
    expect(state.updates.some((u) => u.table === "services")).toBe(false);
    expect(state.notifications).toEqual(["deployment_failed"]);
  });

  it("leaves the running app alone when the image can't be pulled", async () => {
    setup();
    state.createFails = "manifest unknown";

    await processRollbackApplicationJob({ deploymentId: NEW_ID });

    expect(state.rows[NEW_ID]).toMatchObject({ status: "failed", failureReason: "manifest unknown" });
    expect(state.updates.some((u) => u.table === "services")).toBe(false);
    expect(state.logLines.some((line) => line.includes("still running its previous version"))).toBe(true);
  });

  it("skips a redelivered job for a deployment that's already being handled", async () => {
    setup({ rollback: { status: "building" } });

    await processRollbackApplicationJob({ deploymentId: NEW_ID });

    expect(state.createdService).toBeNull();
    expect(state.notifications).toEqual([]);
  });

  it("stops quietly, without marking it failed, when canceled before the service is touched", async () => {
    setup();
    state.canceled = true;

    await processRollbackApplicationJob({ deploymentId: NEW_ID });

    expect(state.createdService).toBeNull();
    expect(state.rows[NEW_ID].status).not.toBe("failed");
    expect(state.logLines).toContain("Rollback canceled");
  });
});
