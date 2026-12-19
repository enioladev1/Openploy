import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  project: { id: "project-1" } as any,
  environments: [] as any[],
  environmentFindFirst: null as any,
  serviceCount: 0,
  inserted: [] as any[],
  updated: [] as any[],
  deleted: 0,
  audits: [] as any[],
  insertError: null as Error | null,
};

vi.mock("@openploy/db", () => ({
  environments: { id: "env-id", projectId: "env-project", name: "env-name", isDefault: "env-default", createdAt: "env-created" },
  services: { id: "svc-id", environmentId: "svc-env" },
  getOrgScopedProject: async () => state.project,
}));

vi.mock("../audit", () => ({
  logAuditEvent: async (_tx: unknown, event: any) => void state.audits.push(event),
}));

vi.mock("../db", () => {
  const writer = {
    insert: () => ({
      values: (values: any) => ({
        returning: async () => {
          if (state.insertError) throw state.insertError;
          const row = { id: "env-new", ...values };
          state.inserted.push(row);
          return [row];
        },
      }),
    }),
    update: () => ({
      set: (values: any) => ({
        where: () => ({
          returning: async () => {
            const row = { id: "env-1", ...values };
            state.updated.push(row);
            return [row];
          },
        }),
      }),
    }),
    delete: () => ({ where: async () => void (state.deleted += 1) }),
  };
  return {
    db: {
      ...writer,
      query: { environments: { findFirst: async () => state.environmentFindFirst } },
      // listEnvironments: select().from().leftJoin().where().groupBy().orderBy()
      // deleteEnvironment: select().from().where()
      select: () => ({
        from: () => ({
          leftJoin: () => ({ where: () => ({ groupBy: () => ({ orderBy: async () => state.environments }) }) }),
          where: async () => [{ value: state.serviceCount }],
        }),
      }),
      transaction: async (fn: any) => fn(writer),
    },
  };
});

const { createEnvironment, renameEnvironment, deleteEnvironment, resolveEnvironmentId, createDefaultEnvironment } = await import(
  "./environment-service"
);

beforeEach(() => {
  state.environments = [{ id: "env-prod", name: "production", isDefault: true, serviceCount: 2 }];
  state.environmentFindFirst = { id: "env-1", projectId: "project-1", name: "staging", isDefault: false };
  state.serviceCount = 0;
  state.inserted = [];
  state.updated = [];
  state.deleted = 0;
  state.audits = [];
  state.insertError = null;
});

describe("createDefaultEnvironment", () => {
  it("creates a default environment named production", async () => {
    const writer = {
      insert: () => ({ values: (v: any) => ({ returning: async () => [{ id: "e", ...v }] }) }),
    };
    const created = await createDefaultEnvironment(writer as any, "project-1");
    expect(created).toMatchObject({ projectId: "project-1", name: "production", isDefault: true });
  });
});

describe("createEnvironment", () => {
  it("creates a non-default environment and audits it", async () => {
    const created = await createEnvironment("org-1", "user-1", { projectId: "project-1", name: "staging" });
    expect(created).toMatchObject({ name: "staging", isDefault: false, projectId: "project-1" });
    expect(state.audits[0]).toMatchObject({ action: "environment.create", organizationId: "org-1", actorUserId: "user-1" });
  });

  it("rejects a name already used, ignoring case", async () => {
    await expect(createEnvironment("org-1", "user-1", { projectId: "project-1", name: "Production" })).rejects.toThrow(/already an environment/);
    expect(state.inserted).toHaveLength(0);
  });

  it("rejects past the per-project limit", async () => {
    state.environments = Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, name: `env-${i}`, isDefault: i === 0 }));
    await expect(createEnvironment("org-1", "user-1", { projectId: "project-1", name: "one-more" })).rejects.toThrow(/at most 20/);
  });

  it("turns a unique-index race into the same friendly error", async () => {
    state.insertError = new Error('duplicate key value violates unique constraint "environments_project_name_idx"');
    await expect(createEnvironment("org-1", "user-1", { projectId: "project-1", name: "staging" })).rejects.toThrow(/already an environment/);
  });

  it("does not leak other database errors as a name clash", async () => {
    state.insertError = new Error("connection reset");
    await expect(createEnvironment("org-1", "user-1", { projectId: "project-1", name: "staging" })).rejects.toThrow(/connection reset/);
  });
});

describe("renameEnvironment", () => {
  it("renames and audits the old and new name", async () => {
    await renameEnvironment("org-1", "user-1", { projectId: "project-1", environmentId: "env-1", name: "qa" });
    expect(state.updated[0]).toMatchObject({ name: "qa" });
    expect(state.audits[0]).toMatchObject({ action: "environment.rename", metadata: { from: "staging", to: "qa" } });
  });

  it("rejects a name another environment already has", async () => {
    await expect(
      renameEnvironment("org-1", "user-1", { projectId: "project-1", environmentId: "env-1", name: "PRODUCTION" }),
    ).rejects.toThrow(/already an environment/);
    expect(state.updated).toHaveLength(0);
  });

  it("is not found when the environment isn't in this project", async () => {
    state.environmentFindFirst = undefined;
    await expect(
      renameEnvironment("org-1", "user-1", { projectId: "project-1", environmentId: "env-x", name: "qa" }),
    ).rejects.toThrow(/Environment not found/);
  });
});

describe("deleteEnvironment", () => {
  it("deletes an empty environment and audits it", async () => {
    await deleteEnvironment("org-1", "user-1", { projectId: "project-1", environmentId: "env-1" });
    expect(state.deleted).toBe(1);
    expect(state.audits[0]).toMatchObject({ action: "environment.delete", metadata: { name: "staging" } });
  });

  it("refuses to delete the default environment", async () => {
    state.environmentFindFirst = { id: "env-prod", projectId: "project-1", name: "production", isDefault: true };
    await expect(deleteEnvironment("org-1", "user-1", { projectId: "project-1", environmentId: "env-prod" })).rejects.toThrow(/default environment/);
    expect(state.deleted).toBe(0);
  });

  it("refuses to delete an environment that still has services", async () => {
    state.serviceCount = 2;
    await expect(deleteEnvironment("org-1", "user-1", { projectId: "project-1", environmentId: "env-1" })).rejects.toThrow(/still has 2 services/);
    expect(state.deleted).toBe(0);
  });
});

describe("resolveEnvironmentId", () => {
  it("returns the named environment when it belongs to the project", async () => {
    expect(await resolveEnvironmentId("project-1", "env-1")).toBe("env-1");
  });

  it("is not found for an environment outside the project", async () => {
    state.environmentFindFirst = undefined;
    await expect(resolveEnvironmentId("project-1", "env-other")).rejects.toThrow(/Environment not found/);
  });

  it("falls back to the project's default environment", async () => {
    state.environmentFindFirst = { id: "env-prod", isDefault: true };
    expect(await resolveEnvironmentId("project-1")).toBe("env-prod");
  });
});
