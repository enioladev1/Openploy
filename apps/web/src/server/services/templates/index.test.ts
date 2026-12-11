import { describe, expect, it } from "vitest";
import { interpolateComposeVariables, normalizeForSwarm, parseComposeYaml, validateComposeSafety } from "@openploy/compose";
import { materializeComposeFiles } from "@openploy/compose/files";
import { TEMPLATE_CATALOG } from "@openploy/shared";
import { getTemplateDefinition } from "./index";
import { resolveTemplateEnvVars } from "./resolve-env";

const TEMPLATES = TEMPLATE_CATALOG.map((entry) => getTemplateDefinition(entry.id));

const CONTEXT = { domainHost: "app-abc123-1-2-3-4.nip.io", userEmail: "owner@example.com", now: new Date("2026-01-01T00:00:00Z") };

describe("template compose files", () => {
  for (const template of TEMPLATES) {
    describe(template.id, () => {
      it("declares exposedInnerService as a real service in its own compose file", () => {
        const parsed = parseComposeYaml(template.composeYaml);
        expect(Object.keys(parsed.services ?? {})).toContain(template.exposedInnerService);
      });

      it("interpolates with every declared env var resolved, parses, normalizes, and passes safety validation", () => {
        const vars = Object.fromEntries(resolveTemplateEnvVars(template.envVars, CONTEXT).map((e) => [e.key, e.value]));
        const { yaml, missingVariables } = interpolateComposeVariables(template.composeYaml, vars);
        expect(missingVariables).toEqual([]);

        const parsed = parseComposeYaml(yaml);
        normalizeForSwarm(parsed);
        const result = validateComposeSafety(parsed, { allowComposeFileMounts: true });
        expect(result.errors).toEqual([]);
        expect(result.valid).toBe(true);

        // The agent rewrites every ../files/ mount; nothing host-mounted may remain.
        materializeComposeFiles(parsed, template.files ?? [], {
          configNamePrefix: "stack-00000000-0000-0000-0000-000000000000",
          configFilePath: (key) => `/tmp/${key}`,
        });
        const { configs: _platformConfigs, ...userAuthored } = parsed;
        expect(validateComposeSafety(userAuthored).errors).toEqual([]);
        for (const config of Object.values((parsed.configs ?? {}) as Record<string, { name: string }>)) {
          expect(config.name.length).toBeLessThanOrEqual(64);
        }
      });

      it("declares each env var once, and derives values in an order the resolver can follow", () => {
        const keys = template.envVars.map((envVar) => envVar.key);
        expect(new Set(keys).size).toBe(keys.length);
        const independent = new Set(
          template.envVars.filter((e) => e.value.type !== "sameAs" && e.value.type !== "jwt").map((e) => e.key),
        );
        const jwts = new Set(template.envVars.filter((e) => e.value.type === "jwt").map((e) => e.key));
        for (const { value } of template.envVars) {
          if (value.type === "jwt") expect(independent).toContain(value.secretKey);
          if (value.type === "sameAs") expect(independent.has(value.key) || jwts.has(value.key), value.key).toBe(true);
        }
      });

      it("mounts every file it ships", () => {
        for (const file of template.files ?? []) {
          const dir = file.path.split("/").slice(0, -1);
          const mountedAsFileOrParent = [file.path, ...dir.map((_, i) => dir.slice(0, i + 1).join("/"))].some((p) =>
            template.composeYaml.includes(`../files/${p}:`),
          );
          expect(mountedAsFileOrParent, file.path).toBe(true);
        }
      });
    });
  }

  it("getTemplateDefinition returns the matching definition for every catalog id", () => {
    for (const entry of TEMPLATE_CATALOG) {
      expect(getTemplateDefinition(entry.id).id).toBe(entry.id);
    }
  });

  it("throws NotFoundError for an unknown template id", () => {
    expect(() => getTemplateDefinition("nope" as never)).toThrow("Unknown template");
  });
});
