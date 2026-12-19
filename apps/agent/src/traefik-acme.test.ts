import { beforeEach, describe, expect, it, vi } from "vitest";

const rewriteTraefikStaticConfigMock = vi.fn(async (..._args: unknown[]) => undefined);
const restartServiceMock = vi.fn(async (..._args: unknown[]) => undefined);
const writeTraefikStaticConfigMock = vi.fn(async (..._args: unknown[]) => undefined);
const setServiceLogRotationMock = vi.fn(async (..._args: unknown[]) => undefined);
vi.mock("@openploy/docker", () => ({
  writeTraefikStaticConfig: (...args: unknown[]) => writeTraefikStaticConfigMock(...args),
  setServiceLogRotation: (...args: unknown[]) => setServiceLogRotationMock(...args),
  rewriteTraefikStaticConfig: (...args: unknown[]) => rewriteTraefikStaticConfigMock(...args),
  restartService: (...args: unknown[]) => restartServiceMock(...args),
}));

vi.mock("@openploy/traefik", () => ({
  renderTraefikStaticConfig: (email: string | null, options: { accessLog?: boolean } = {}) =>
    `rendered-config-for-${email}${options.accessLog ? "-with-access-log" : ""}`,
}));

const { applyAnalyticsAccessLog, setAcmeEmail } = await import("./traefik-acme");

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  rewriteTraefikStaticConfigMock.mockClear();
  restartServiceMock.mockClear();
  writeTraefikStaticConfigMock.mockClear();
  setServiceLogRotationMock.mockClear();
  process.env = { ...ORIGINAL_ENV };
});

describe("setAcmeEmail", () => {
  it("rewrites the static config with the rendered content, then restarts traefik", async () => {
    delete process.env.TRAEFIK_STATIC_VOLUME;
    delete process.env.TRAEFIK_ACME_VOLUME;
    delete process.env.TRAEFIK_SERVICE_NAME;

    await setAcmeEmail("admin@example.com");

    expect(rewriteTraefikStaticConfigMock).toHaveBeenCalledWith(
      "traefik_static",
      "traefik_acme",
      "rendered-config-for-admin@example.com",
    );
    expect(restartServiceMock).toHaveBeenCalledWith("openploy_traefik");
  });

  it("uses overridden volume/service names from env vars when set", async () => {
    process.env.TRAEFIK_STATIC_VOLUME = "/private/tmp/openploy-traefik-static";
    process.env.TRAEFIK_ACME_VOLUME = "/private/tmp/openploy-traefik-acme";
    process.env.TRAEFIK_SERVICE_NAME = "traefik-dev";

    await setAcmeEmail("dev@example.com");

    expect(rewriteTraefikStaticConfigMock).toHaveBeenCalledWith(
      "/private/tmp/openploy-traefik-static",
      "/private/tmp/openploy-traefik-acme",
      "rendered-config-for-dev@example.com",
    );
    expect(restartServiceMock).toHaveBeenCalledWith("traefik-dev");
  });

  it("restarts traefik only after the rewrite resolves, not before", async () => {
    const callOrder: string[] = [];
    rewriteTraefikStaticConfigMock.mockImplementationOnce(async () => {
      callOrder.push("rewrite");
    });
    restartServiceMock.mockImplementationOnce(async () => {
      callOrder.push("restart");
    });

    await setAcmeEmail("admin@example.com");

    expect(callOrder).toEqual(["rewrite", "restart"]);
  });
});

describe("setAcmeEmail and web analytics", () => {
  it("keeps the access log on when analytics is on", async () => {
    await setAcmeEmail("admin@example.com", { accessLog: true });
    expect(rewriteTraefikStaticConfigMock).toHaveBeenCalledWith(
      "traefik_static",
      "traefik_acme",
      "rendered-config-for-admin@example.com-with-access-log",
    );
  });
});

describe("applyAnalyticsAccessLog", () => {
  beforeEach(() => {
    delete process.env.TRAEFIK_STATIC_VOLUME;
    delete process.env.TRAEFIK_SERVICE_NAME;
  });

  it("turning on writes the config with the access log, caps the log's size, and never touches the ACME account", async () => {
    await applyAnalyticsAccessLog("admin@example.com", true);
    expect(writeTraefikStaticConfigMock).toHaveBeenCalledWith("traefik_static", "rendered-config-for-admin@example.com-with-access-log");
    expect(setServiceLogRotationMock).toHaveBeenCalledWith("openploy_traefik", { maxSizeMb: 10, maxFiles: 3 });
    expect(rewriteTraefikStaticConfigMock).not.toHaveBeenCalled();
  });

  it("turning off writes the config without it and restarts Traefik", async () => {
    await applyAnalyticsAccessLog("admin@example.com", false);
    expect(writeTraefikStaticConfigMock).toHaveBeenCalledWith("traefik_static", "rendered-config-for-admin@example.com");
    expect(restartServiceMock).toHaveBeenCalledWith("openploy_traefik");
    expect(setServiceLogRotationMock).not.toHaveBeenCalled();
    expect(rewriteTraefikStaticConfigMock).not.toHaveBeenCalled();
  });

  it("works before an ACME email exists", async () => {
    await applyAnalyticsAccessLog(null, true);
    expect(writeTraefikStaticConfigMock).toHaveBeenCalledWith("traefik_static", "rendered-config-for-null-with-access-log");
  });

  it("restarts only after the config is written", async () => {
    const order: string[] = [];
    writeTraefikStaticConfigMock.mockImplementationOnce(async () => void order.push("write"));
    setServiceLogRotationMock.mockImplementationOnce(async () => void order.push("restart"));
    await applyAnalyticsAccessLog("a@b.com", true);
    expect(order).toEqual(["write", "restart"]);
  });
});
