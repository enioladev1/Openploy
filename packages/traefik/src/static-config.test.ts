import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { renderTraefikStaticConfig } from "./static-config";

describe("renderTraefikStaticConfig", () => {
  it("interpolates the given email into the acme.email field", () => {
    const config = renderTraefikStaticConfig("admin@example.com");
    expect(config).toContain('email: "admin@example.com"');
  });

  it("always points storage and the dynamic provider at the same fixed paths", () => {
    const config = renderTraefikStaticConfig("a@b.com");
    expect(config).toContain("storage: /etc/traefik/acme/acme.json");
    expect(config).toContain("directory: /etc/traefik/dynamic");
  });

  it("keeps the traefik entrypoint bound to loopback only, never publicly exposed", () => {
    const config = renderTraefikStaticConfig("a@b.com");
    expect(config).toContain('address: "127.0.0.1:8080"');
  });

  it("matches the installer's hand-written file when there is no email and no access log", () => {
    const installerFile = readFileSync(new URL("../../../installer/traefik/traefik.yml", import.meta.url), "utf8");
    expect(renderTraefikStaticConfig(null)).toBe(installerFile);
  });

  it("leaves out the email line entirely when there is none", () => {
    expect(renderTraefikStaticConfig(null)).not.toContain("email:");
  });

  it("has no access log unless asked for", () => {
    expect(parse(renderTraefikStaticConfig("a@b.com")).accessLog).toBeUndefined();
    expect(parse(renderTraefikStaticConfig("a@b.com", { accessLog: false })).accessLog).toBeUndefined();
  });

  describe("with the access log on", () => {
    const config = parse(renderTraefikStaticConfig("a@b.com", { accessLog: true }));

    it("logs JSON, so each line can be parsed safely", () => {
      expect(config.accessLog.format).toBe("json");
    });

    it("drops every field and header except the ones analytics reads", () => {
      expect(config.accessLog.fields.defaultMode).toBe("drop");
      expect(Object.keys(config.accessLog.fields.names).sort()).toEqual(
        ["ClientHost", "DownstreamContentSize", "DownstreamStatus", "Duration", "RequestHost", "RequestMethod", "RequestPath", "RouterName", "StartUTC"].sort(),
      );
      expect(config.accessLog.fields.headers.defaultMode).toBe("drop");
      expect(Object.keys(config.accessLog.fields.headers.names).sort()).toEqual(["Accept", "Referer", "User-Agent"]);
    });

    it("never keeps cookies, authorization or the query string", () => {
      const text = renderTraefikStaticConfig("a@b.com", { accessLog: true });
      expect(text).not.toMatch(/Cookie|Authorization|RequestLine|RequestAddr|ClientUsername/i);
    });

    it("keeps the rest of the config unchanged", () => {
      const without = parse(renderTraefikStaticConfig("a@b.com"));
      const { accessLog: _accessLog, ...rest } = config;
      expect(rest).toEqual(without);
    });
  });
});
