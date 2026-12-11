import "server-only";
import type { TemplateId } from "@openploy/shared";

export type TemplateEnvValue =
  | { type: "fixed"; value: string }
  // Key exists with a blank value the user fills in themselves later - for
  // settings only the user knows, with nothing to point it at automatically.
  | { type: "empty" }
  // Resolved to the nip.io host generated for this deployment (no scheme) -
  // e.g. n8n's N8N_HOST, which must match the domain actually routing to it.
  | { type: "domainHost" }
  // The generated host substituted into a pattern wherever "{host}" appears -
  // e.g. "https://{host}" for an app's public URL (Chatwoot's FRONTEND_URL,
  // Grafana's GF_SERVER_ROOT_URL). https because template domains are always
  // created with TLS on.
  | { type: "domainTemplate"; value: string }
  // The email of the user deploying the template - e.g. pgAdmin's initial
  // login, so they sign in with an address they already know.
  | { type: "userEmail" }
  | { type: "generatedSecret"; bytes: number }
  // A random string in a fixed shape: every "{hex:N}" becomes N random hex
  // characters - e.g. Supabase's "sb_publishable_{hex:22}_{hex:8}" API keys.
  | { type: "generatedPattern"; value: string }
  | { type: "uuid" }
  // The same value as another variable of this template - for apps that read
  // one setting under two names (Supabase's ANON_KEY_ASYMMETRIC).
  | { type: "sameAs"; key: string }
  // An HS256 JWT signed with another variable of this template as the key,
  // e.g. Supabase's ANON_KEY/SERVICE_ROLE_KEY signed with its JWT_SECRET.
  // iat/exp are added at deploy time; exp is `expiresInYears` out.
  | { type: "jwt"; secretKey: string; payload: Record<string, string>; expiresInYears: number };

export interface TemplateEnvVarSpec {
  key: string;
  value: TemplateEnvValue;
}

export interface TemplateFile {
  /** Relative to the compose file's ../files/ directory - a mount of `../files/volumes/db/roles.sql` reads `volumes/db/roles.sql`. */
  path: string;
  content: string;
}

export interface TemplateDefinition {
  id: TemplateId;
  composeYaml: string;
  /** Which service inside the compose stack gets the platform's managed env vars/network and the domain route. */
  exposedInnerService: string;
  exposedPort: number;
  envVars: TemplateEnvVarSpec[];
  /** Config files the compose file mounts from ../files/ - see packages/compose materializeComposeFiles. */
  files?: TemplateFile[];
}
