import "server-only";
import type { TemplateDefinition } from "./types";

// Based on GlitchTip's official compose.sample.yml (single all_in_one web
// service: web + worker + migrations on startup), with:
// - a generated Postgres password instead of POSTGRES_HOST_AUTH_METHOD=trust;
// - services prefixed glitchtip-*, because the exposed one also joins
//   platform_internal, where "postgres" and "web" are the platform's own.
// Email starts as consolemail:// (printed to the container log) until the
// user sets EMAIL_URL to their SMTP server.
export const glitchtipTemplate: TemplateDefinition = {
  id: "glitchtip",
  exposedInnerService: "glitchtip-web",
  exposedPort: 8000,
  envVars: [
    { key: "GLITCHTIP_DOMAIN", value: { type: "domainTemplate", value: "https://{host}" } },
    { key: "SECRET_KEY", value: { type: "generatedSecret", bytes: 32 } },
    { key: "POSTGRES_PASSWORD", value: { type: "generatedSecret", bytes: 16 } },
    { key: "DEFAULT_FROM_EMAIL", value: { type: "domainTemplate", value: "glitchtip@{host}" } },
    { key: "EMAIL_URL", value: { type: "fixed", value: "consolemail://" } },
    // GlitchTip's own default. Set to False once your account exists, so
    // strangers can't sign up on a public URL.
    { key: "ENABLE_USER_REGISTRATION", value: { type: "fixed", value: "True" } },
  ],
  composeYaml: `x-environment: &default-environment
  DATABASE_URL: postgres://postgres:\${POSTGRES_PASSWORD}@glitchtip-postgres:5432/postgres
  VALKEY_URL: redis://glitchtip-valkey:6379
  SECRET_KEY: \${SECRET_KEY}
  EMAIL_URL: \${EMAIL_URL}
  GLITCHTIP_DOMAIN: \${GLITCHTIP_DOMAIN}
  DEFAULT_FROM_EMAIL: \${DEFAULT_FROM_EMAIL}
  ENABLE_USER_REGISTRATION: \${ENABLE_USER_REGISTRATION}
  ENABLE_ADMIN: "False"
  ENABLE_OPENAPI: "False"
  GLITCHTIP_ENABLE_MCP: "False"
  GLITCHTIP_ENABLE_DUCKDB: "False"

services:
  glitchtip-postgres:
    image: postgres:18
    # GlitchTip's partitioned tables need more locks than Postgres allows by default.
    command: -c max_locks_per_transaction=512
    environment:
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    restart: unless-stopped
    volumes:
      - pg-data:/var/lib/postgresql

  glitchtip-valkey:
    image: valkey/valkey:9
    restart: unless-stopped

  glitchtip-web:
    image: glitchtip/glitchtip:6
    depends_on:
      - glitchtip-postgres
      - glitchtip-valkey
    environment:
      <<: *default-environment
      SERVER_ROLE: all_in_one
    restart: unless-stopped
    volumes:
      - uploads:/code/uploads

volumes:
  pg-data:
  uploads:
`,
};
