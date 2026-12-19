import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  appRow: { cpuLimit: 1, memoryLimitMb: 512 } as any,
  dbRow: { cpuLimit: 1, memoryLimitMb: 512 } as any,
  composeRow: { cpuLimit: null, memoryLimitMb: null } as any,
  updates: [] as { table: unknown; values: any }[],
  audits: [] as any[],
};

const enqueueJobMock = vi.fn(async () => undefined);
vi.mock("@openploy/queue", () => ({ enqueueJob: (...args: any[]) => (enqueueJobMock as any)(...args) }));

vi.mock("@openploy/db", () => ({
  applicationServices: { serviceId: "app-service-col", tag: "app" },
  databaseServices: { serviceId: "db-service-col", tag: "db" },
  composeServices: { serviceId: "compose-service-col", tag: "compose" },
}));

vi.mock("../audit", () => ({
  logAuditEvent: async (_tx: unknown, event: any) => void state.audits.push(event),
}));

vi.mock("./system-stats-service", () => ({
  getHostCapacity: async () => ({ cpuCores: 4, memoryMb: 8000 }),
}));

vi.mock("../db", () => {
  const tx = {
    update: (table: unknown) => ({
      set: (values: any) => ({
        where: async () => void state.updates.push({ table, values }),
      }),
    }),
  };
  return {
    db: {
      query: {
        applicationServices: { findFirst: async () => state.appRow },
        databaseServices: { findFirst: async () => state.dbRow },
        composeServices: { findFirst: async () => state.composeRow },
      },
      transaction: async (fn: any) => fn(tx),
    },
  };
});

const { getServiceResources, updateServiceResources } = await import("./resources-service");

const app = { id: "svc-app", type: "application" } as any;
const database = { id: "svc-db", type: "database" } as any;
const compose = { id: "svc-compose", type: "compose" } as any;

beforeEach(() => {
  state.updates = [];
  state.audits = [];
  enqueueJobMock.mockClear();
});

describe("getServiceResources", () => {
  it("returns the app's limits with the host capacity", async () => {
    expect(await getServiceResources(app)).toEqual({
      type: "application",
      cpuLimit: 1,
      memoryLimitMb: 512,
      host: { cpuCores: 4, memoryMb: 8000 },
      perContainer: false,
    });
  });

  it("marks a compose stack's limits as per container, and unset as null", async () => {
    const result = await getServiceResources(compose);
    expect(result.perContainer).toBe(true);
    expect(result.cpuLimit).toBeNull();
    expect(result.memoryLimitMb).toBeNull();
  });
});

describe("updateServiceResources", () => {
  it("saves an application's limits, audits before/after, and asks the agent to apply them", async () => {
    await updateServiceResources("org-1", "user-1", app, { serviceId: app.id, cpuLimit: 2, memoryLimitMb: 1024 });

    expect(state.updates).toHaveLength(1);
    expect(state.updates[0]!.values).toEqual({ cpuLimit: 2, memoryLimitMb: 1024 });
    expect(state.audits[0]).toMatchObject({
      organizationId: "org-1",
      actorUserId: "user-1",
      action: "service.update_resources",
      targetId: "svc-app",
      metadata: { before: { cpuLimit: 1, memoryLimitMb: 512 }, after: { cpuLimit: 2, memoryLimitMb: 1024 } },
    });
    expect(enqueueJobMock).toHaveBeenCalledWith("update-service-resources", { serviceId: "svc-app" });
  });

  it("saves a database's limits to the database row", async () => {
    await updateServiceResources("org-1", "user-1", database, { serviceId: database.id, cpuLimit: 0.5, memoryLimitMb: 256 });
    expect((state.updates[0]!.table as any).tag).toBe("db");
  });

  it("rejects clearing a limit on an application or database", async () => {
    await expect(
      updateServiceResources("org-1", "user-1", app, { serviceId: app.id, cpuLimit: null, memoryLimitMb: 512 }),
    ).rejects.toThrow(/both a CPU and a memory limit/);
    await expect(
      updateServiceResources("org-1", "user-1", database, { serviceId: database.id, cpuLimit: 1, memoryLimitMb: null }),
    ).rejects.toThrow(/both a CPU and a memory limit/);
    expect(state.updates).toHaveLength(0);
    expect(enqueueJobMock).not.toHaveBeenCalled();
  });

  it("allows a compose stack to clear its limits", async () => {
    await updateServiceResources("org-1", "user-1", compose, { serviceId: compose.id, cpuLimit: null, memoryLimitMb: null });
    expect(state.updates[0]!.values).toEqual({ cpuLimit: null, memoryLimitMb: null });
    expect((state.updates[0]!.table as any).tag).toBe("compose");
  });

  it("rejects more CPU than the server has", async () => {
    await expect(
      updateServiceResources("org-1", "user-1", app, { serviceId: app.id, cpuLimit: 5, memoryLimitMb: 512 }),
    ).rejects.toThrow(/4 CPUs/);
    expect(state.updates).toHaveLength(0);
  });

  it("rejects more memory than the server has", async () => {
    await expect(
      updateServiceResources("org-1", "user-1", app, { serviceId: app.id, cpuLimit: 1, memoryLimitMb: 9000 }),
    ).rejects.toThrow(/8000 MB/);
    expect(enqueueJobMock).not.toHaveBeenCalled();
  });

  it("accepts exactly the server's capacity", async () => {
    await updateServiceResources("org-1", "user-1", app, { serviceId: app.id, cpuLimit: 4, memoryLimitMb: 8000 });
    expect(state.updates).toHaveLength(1);
  });
});
