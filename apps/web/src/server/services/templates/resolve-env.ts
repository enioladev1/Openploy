import "server-only";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { TemplateEnvValue, TemplateEnvVarSpec } from "./types";

export interface EnvResolutionContext {
  domainHost: string;
  userEmail: string;
  now: Date;
}

type IndependentEnvValue = Exclude<TemplateEnvValue, { type: "sameAs" } | { type: "jwt" }>;

function resolveIndependentValue(value: IndependentEnvValue, context: EnvResolutionContext): string {
  switch (value.type) {
    case "fixed":
      return value.value;
    case "empty":
      return "";
    case "domainHost":
      return context.domainHost;
    case "domainTemplate":
      return value.value.replaceAll("{host}", context.domainHost);
    case "userEmail":
      return context.userEmail;
    case "generatedSecret":
      return randomBytes(value.bytes).toString("hex");
    case "generatedPattern":
      return value.value.replace(/\{hex:(\d+)\}/g, (_, length: string) =>
        randomBytes(Math.ceil(Number(length) / 2)).toString("hex").slice(0, Number(length)),
      );
    case "uuid":
      return randomUUID();
  }
}

function base64UrlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function signHs256Jwt(payload: Record<string, unknown>, secret: string): string {
  const signingInput = `${base64UrlJson({ alg: "HS256", typ: "JWT" })}.${base64UrlJson(payload)}`;
  const signature = createHmac("sha256", secret).update(signingInput).digest("base64url");
  return `${signingInput}.${signature}`;
}

const SECRET_KEY_NAME = /PASS|SECRET|TOKEN|_KEY$|^KEY$|API_KEY/i;

/**
 * Whether the deploy log should redact this value (env var isSecret). Only
 * real credentials: redacting every value also blanked ordinary words that
 * show up in Docker's own output - a template's POSTGRES_DATABASE=chatwoot
 * turned every "chatwoot-rails" service name into "***-rails". A blank value
 * the user fills in later is judged by its name (SMTP_PASSWORD yes,
 * SMTP_ADDRESS no).
 */
function isSecretSpec(spec: TemplateEnvVarSpec, specs: TemplateEnvVarSpec[], seen = new Set<string>()): boolean {
  switch (spec.value.type) {
    case "generatedSecret":
    case "generatedPattern":
    case "jwt":
      return true;
    case "empty":
      return SECRET_KEY_NAME.test(spec.key);
    case "sameAs": {
      if (seen.has(spec.key)) return true;
      seen.add(spec.key);
      const target = specs.find((s) => s.key === (spec.value as { key: string }).key);
      return target ? isSecretSpec(target, specs, seen) : true;
    }
    default:
      return false;
  }
}

/**
 * In passes: every value that stands on its own first, then JWTs signed with
 * one of those, then copies (sameAs) of either. So a JWT's secret must be an
 * independent value and a copy must not point at another copy -
 * templates/index.test.ts enforces that for every template.
 */
export function resolveTemplateEnvVars(
  specs: TemplateEnvVarSpec[],
  context: EnvResolutionContext,
): Array<{ key: string; value: string; isSecret: boolean }> {
  const resolved = new Map<string, string>();
  for (const spec of specs) {
    if (spec.value.type !== "sameAs" && spec.value.type !== "jwt") {
      resolved.set(spec.key, resolveIndependentValue(spec.value, context));
    }
  }

  const lookup = (key: string) => {
    const value = resolved.get(key);
    if (value === undefined) throw new Error(`Template env var references unknown variable "${key}"`);
    return value;
  };

  for (const spec of specs) {
    if (spec.value.type !== "jwt") continue;
    const issuedAt = Math.floor(context.now.getTime() / 1000);
    const expiresAt = new Date(context.now);
    expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + spec.value.expiresInYears);
    resolved.set(
      spec.key,
      signHs256Jwt(
        { ...spec.value.payload, iat: issuedAt, exp: Math.floor(expiresAt.getTime() / 1000) },
        lookup(spec.value.secretKey),
      ),
    );
  }

  // Last, so a copy can be of a signed JWT too (Supabase's ANON_KEY_ASYMMETRIC).
  for (const spec of specs) {
    if (spec.value.type === "sameAs") resolved.set(spec.key, lookup(spec.value.key));
  }

  return specs.map((spec) => ({ key: spec.key, value: resolved.get(spec.key)!, isSecret: isSecretSpec(spec, specs) }));
}
