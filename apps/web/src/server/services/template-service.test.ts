import { beforeEach, describe, expect, it, vi } from "vitest";

const state = {
  project: { id: "project-1" } as any,
  existingServiceNames: [] as string[],
};

// Bare vi.fn() (no implementation given) infers the permissive
// Mock<(...args: any[]) => any> type, which a spread of `args: any[]` can
// pass back into - and the closures below (not a direct reference) defer
// accessing these consts until call time, past vi.mock's hoisting.
const getOrgScopedProjectMock = vi.fn();
vi.mock("@openploy/db", () => ({
  getOrgScopedProject: (...args: any[]) => getOrgScopedProjectMock(...args),
  services: { projectId: "projectId", environmentId: "environmentId" },
  users: { id: "id" },
  composeServices: { serviceId: "serviceId" },
}));
getOrgScopedProjectMock.mockImplementation(async () => state.project);

vi.mock("./environment-service", () => ({
  resolveEnvironmentId: async (_projectId: string, environmentId?: string) => environmentId ?? "env-default",
}));

const servicesFindManyMock = vi.fn();
const composeUpdateSetMock = vi.fn();
vi.mock("../db", () => ({
  db: {
    update: () => ({
      set: (values: unknown) => {
        composeUpdateSetMock(values);
        return { where: async () => undefined };
      },
    }),
    query: {
      services: { findMany: (...args: any[]) => servicesFindManyMock(...args) },
      users: { findFirst: async () => ({ email: "owner@example.com" }) },
    },
  },
}));
servicesFindManyMock.mockImplementation(async () => state.existingServiceNames.map((name) => ({ name })));

const createComposeServiceShellMock = vi.fn();
const setComposeSourceMock = vi.fn();
const setExposedInnerServiceMock = vi.fn();
vi.mock("./compose-service", () => ({
  createComposeServiceShell: (...args: any[]) => createComposeServiceShellMock(...args),
  setComposeSource: (...args: any[]) => setComposeSourceMock(...args),
  setExposedInnerService: (...args: any[]) => setExposedInnerServiceMock(...args),
}));
createComposeServiceShellMock.mockImplementation(async (_org: string, _user: string, input: any) => ({
  id: "service-1",
  name: input.name,
}));
setComposeSourceMock.mockImplementation(async () => ({}));
setExposedInnerServiceMock.mockImplementation(async () => ({}));

const generateNipIoDomainMock = vi.fn();
vi.mock("./domain-service", () => ({
  generateNipIoDomain: (...args: any[]) => generateNipIoDomainMock(...args),
}));
generateNipIoDomainMock.mockImplementation(async () => ({ id: "domain-1", host: "n8n-abc123-1-2-3-4.nip.io" }));

const setEnvVarsBulkMock = vi.fn();
vi.mock("./env-var-service", () => ({
  setEnvVarsBulk: (...args: any[]) => setEnvVarsBulkMock(...args),
}));
setEnvVarsBulkMock.mockImplementation(async () => undefined);

const { deployTemplate } = await import("./template-service");

describe("deployTemplate", () => {
  beforeEach(() => {
    state.project = { id: "project-1" };
    state.existingServiceNames = [];
    getOrgScopedProjectMock.mockClear();
    servicesFindManyMock.mockClear();
    createComposeServiceShellMock.mockClear();
    setComposeSourceMock.mockClear();
    setExposedInnerServiceMock.mockClear();
    generateNipIoDomainMock.mockClear();
    setEnvVarsBulkMock.mockClear();
    composeUpdateSetMock.mockClear();
  });

  it("throws when the project isn't found (or isn't in this org)", async () => {
    state.project = null;
    await expect(deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "n8n" })).rejects.toThrow(
      "Project not found",
    );
  });

  it("creates the compose shell named after the template id when it's not already taken", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "excalidraw" });
    expect(createComposeServiceShellMock).toHaveBeenCalledWith(
      "org-1",
      "user-1",
      { projectId: "project-1", environmentId: "env-default", name: "excalidraw" },
      "excalidraw",
    );
  });

  it("appends -2 when the plain template id is already used in this project", async () => {
    state.existingServiceNames = ["excalidraw"];
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "excalidraw" });
    expect(createComposeServiceShellMock).toHaveBeenCalledWith(
      "org-1",
      "user-1",
      { projectId: "project-1", environmentId: "env-default", name: "excalidraw-2" },
      "excalidraw",
    );
  });

  it("generates the nip.io domain targeting the template's exposed port", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "n8n" });
    expect(generateNipIoDomainMock).toHaveBeenCalledWith({ serviceId: "service-1", targetPort: 5678, enableTls: true });
  });

  it("resolves N8N_HOST to the generated domain's host, and keeps its fixed-value env vars as given", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "n8n" });
    expect(setEnvVarsBulkMock).toHaveBeenCalledWith("org-1", "user-1", {
      serviceId: "service-1",
      scope: "runtime",
      entries: [
        { key: "N8N_HOST", value: "n8n-abc123-1-2-3-4.nip.io", isSecret: false },
        { key: "N8N_PORT", value: "5678", isSecret: false },
        { key: "GENERIC_TIMEZONE", value: "Europe/Berlin", isSecret: false },
      ],
    });
  });

  it("pre-fills phpMyAdmin's limits with the compose file's defaults", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "phpmyadmin" });
    expect(setEnvVarsBulkMock).toHaveBeenCalledWith("org-1", "user-1", {
      serviceId: "service-1",
      scope: "runtime",
      entries: [
        { key: "UPLOAD_LIMIT", value: "64M", isSecret: false },
        { key: "MEMORY_LIMIT", value: "256M", isSecret: false },
        { key: "MAX_EXECUTION_TIME", value: "300", isSecret: false },
      ],
    });
  });

  it("fills domain-based values from the generated host (Chatwoot's FRONTEND_URL)", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "chatwoot" });
    const entries: { key: string; value: string }[] = setEnvVarsBulkMock.mock.lastCall?.[2].entries;
    expect(entries.find((e) => e.key === "FRONTEND_URL")?.value).toBe("https://n8n-abc123-1-2-3-4.nip.io");
    expect(entries.find((e) => e.key === "SECRET_KEY_BASE")?.value).toMatch(/^[0-9a-f]{128}$/);
    expect(entries.find((e) => e.key === "SMTP_PASSWORD")?.value).toBe("");
  });

  it("marks only real credentials secret, so ordinary values stay readable in deploy logs", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "chatwoot" });
    const entries: { key: string; isSecret: boolean }[] = setEnvVarsBulkMock.mock.lastCall?.[2].entries;
    const isSecret = (key: string) => entries.find((e) => e.key === key)?.isSecret;
    expect(isSecret("POSTGRES_DATABASE")).toBe(false);
    expect(isSecret("FRONTEND_URL")).toBe(false);
    expect(isSecret("SECRET_KEY_BASE")).toBe(true);
    expect(isSecret("POSTGRES_PASSWORD")).toBe(true);
    expect(isSecret("SMTP_PASSWORD")).toBe(true);
    expect(isSecret("SMTP_ADDRESS")).toBe(false);
  });

  it("uses the deploying user's email for pgAdmin's login", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "pgadmin" });
    const entries: { key: string; value: string }[] = setEnvVarsBulkMock.mock.lastCall?.[2].entries;
    expect(entries.find((e) => e.key === "PGADMIN_DEFAULT_EMAIL")?.value).toBe("owner@example.com");
    expect(entries.find((e) => e.key === "PGADMIN_DEFAULT_PASSWORD")?.value).toMatch(/^[0-9a-f]{24}$/);
  });

  it("skips the env var bulk-set entirely for a template with none (excalidraw)", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "excalidraw" });
    expect(setEnvVarsBulkMock).not.toHaveBeenCalled();
  });

  it("sets the compose source and exposed inner service from the template", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "phpmyadmin" });
    expect(setComposeSourceMock).toHaveBeenCalledWith("org-1", {
      serviceId: "service-1",
      sourceType: "raw",
      rawComposeContent: expect.stringContaining("phpmyadmin/phpmyadmin:5.2.3"),
    });
    expect(setExposedInnerServiceMock).toHaveBeenCalledWith("service-1", "phpmyadmin");
  });

  it("stores Supabase's config files and signs its API keys with its own JWT secret", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "supabase" });
    const entries: { key: string; value: string }[] = setEnvVarsBulkMock.mock.lastCall?.[2].entries;
    const value = (key: string) => entries.find((e) => e.key === key)?.value;

    const [header, payload, signature] = value("ANON_KEY")!.split(".");
    expect(JSON.parse(Buffer.from(payload!, "base64url").toString())).toMatchObject({ role: "anon", iss: "supabase" });
    const { createHmac } = await import("node:crypto");
    expect(createHmac("sha256", value("JWT_SECRET")!).update(`${header}.${payload}`).digest("base64url")).toBe(signature);
    expect(value("ANON_KEY_ASYMMETRIC")).toBe(value("ANON_KEY"));
    expect(value("REALTIME_DB_ENC_KEY")).toMatch(/^[0-9a-f]{16}$/);
    expect(value("API_EXTERNAL_URL")).toBe("https://n8n-abc123-1-2-3-4.nip.io/auth/v1");

    expect(composeUpdateSetMock).toHaveBeenCalledWith({
      templateFiles: expect.arrayContaining([expect.objectContaining({ path: "volumes/api/envoy/envoy.yaml" })]),
    });
    expect(setExposedInnerServiceMock).toHaveBeenCalledWith("service-1", "api-gw");
  });

  it("stores no files for a template without any", async () => {
    await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "n8n" });
    expect(composeUpdateSetMock).not.toHaveBeenCalled();
  });

  it("never triggers a deployment - the user deploys manually once they've reviewed it", async () => {
    const result = await deployTemplate("org-1", "user-1", { projectId: "project-1", templateId: "n8n" });
    expect(result).toEqual({ id: "service-1", name: "n8n" });
  });
});
