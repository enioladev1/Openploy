import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { resolveTemplateEnvVars, signHs256Jwt } from "./resolve-env";

const CONTEXT = { domainHost: "sb-abc-1-2-3-4.nip.io", userEmail: "owner@example.com", now: new Date("2026-01-01T00:00:00Z") };

function decodePart(part: string): unknown {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

describe("resolveTemplateEnvVars", () => {
  it("signs a JWT with the template's own generated secret", () => {
    const resolved = resolveTemplateEnvVars(
      [
        { key: "ANON_KEY", value: { type: "jwt", secretKey: "JWT_SECRET", payload: { role: "anon", iss: "supabase" }, expiresInYears: 10 } },
        { key: "JWT_SECRET", value: { type: "generatedSecret", bytes: 20 } },
      ],
      CONTEXT,
    );
    const values = Object.fromEntries(resolved.map((e) => [e.key, e.value]));
    expect(values.JWT_SECRET).toMatch(/^[0-9a-f]{40}$/);

    const [header, payload, signature] = values.ANON_KEY!.split(".");
    expect(decodePart(header!)).toEqual({ alg: "HS256", typ: "JWT" });
    expect(decodePart(payload!)).toEqual({ role: "anon", iss: "supabase", iat: 1767225600, exp: 2082758400 });
    const expected = createHmac("sha256", values.JWT_SECRET!).update(`${header}.${payload}`).digest("base64url");
    expect(signature).toBe(expected);
  });

  it("keeps the template's order and copies sameAs values", () => {
    const resolved = resolveTemplateEnvVars(
      [
        { key: "COPY", value: { type: "sameAs", key: "ORIGINAL" } },
        { key: "ORIGINAL", value: { type: "fixed", value: "x" } },
      ],
      CONTEXT,
    );
    expect(resolved).toEqual([
      { key: "COPY", value: "x", isSecret: false },
      { key: "ORIGINAL", value: "x", isSecret: false },
    ]);
  });

  it("treats a copy of a secret as a secret", () => {
    const resolved = resolveTemplateEnvVars(
      [
        { key: "JWT_SECRET", value: { type: "generatedSecret", bytes: 20 } },
        { key: "ANON_KEY", value: { type: "jwt", secretKey: "JWT_SECRET", payload: {}, expiresInYears: 1 } },
        { key: "ANON_KEY_ASYMMETRIC", value: { type: "sameAs", key: "ANON_KEY" } },
        { key: "DASHBOARD_USERNAME", value: { type: "fixed", value: "supabase" } },
      ],
      CONTEXT,
    );
    expect(resolved.map((e) => [e.key, e.isSecret])).toEqual([
      ["JWT_SECRET", true],
      ["ANON_KEY", true],
      ["ANON_KEY_ASYMMETRIC", true],
      ["DASHBOARD_USERNAME", false],
    ]);
  });

  it("fills {hex:N} patterns with exactly N hex characters", () => {
    const [entry] = resolveTemplateEnvVars([{ key: "K", value: { type: "generatedPattern", value: "sb_secret_{hex:22}_{hex:8}" } }], CONTEXT);
    expect(entry!.value).toMatch(/^sb_secret_[0-9a-f]{22}_[0-9a-f]{8}$/);
  });

  it("generates a UUID", () => {
    const [entry] = resolveTemplateEnvVars([{ key: "K", value: { type: "uuid" } }], CONTEXT);
    expect(entry!.value).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("throws on a reference to a variable the template doesn't declare", () => {
    expect(() => resolveTemplateEnvVars([{ key: "K", value: { type: "sameAs", key: "MISSING" } }], CONTEXT)).toThrow("MISSING");
  });
});

describe("signHs256Jwt", () => {
  it("produces a compact three-part token", () => {
    expect(signHs256Jwt({ a: 1 }, "secret").split(".")).toHaveLength(3);
  });
});
