import "server-only";
import type { TemplateDefinition } from "./types";

// Secrets (SECRET_KEY_BASE, POSTGRES_PASSWORD) are generated per install, and
// SMTP starts blank - emails stay off until the user enters their own mail
// provider in Environment variables. The first admin account is created on
// first visit (Chatwoot's onboarding screen), which works with sign-up off.
export const chatwootTemplate: TemplateDefinition = {
  id: "chatwoot",
  exposedInnerService: "chatwoot-rails",
  exposedPort: 3000,
  envVars: [
    { key: "FRONTEND_URL", value: { type: "domainTemplate", value: "https://{host}" } },
    { key: "SECRET_KEY_BASE", value: { type: "generatedSecret", bytes: 64 } },
    { key: "RAILS_ENV", value: { type: "fixed", value: "production" } },
    { key: "NODE_ENV", value: { type: "fixed", value: "production" } },
    { key: "INSTALLATION_ENV", value: { type: "fixed", value: "docker" } },
    { key: "RAILS_LOG_TO_STDOUT", value: { type: "fixed", value: "true" } },
    { key: "LOG_LEVEL", value: { type: "fixed", value: "info" } },
    { key: "DEFAULT_LOCALE", value: { type: "fixed", value: "en" } },
    { key: "POSTGRES_HOST", value: { type: "fixed", value: "chatwoot-postgres" } },
    { key: "POSTGRES_PORT", value: { type: "fixed", value: "5432" } },
    { key: "POSTGRES_DATABASE", value: { type: "fixed", value: "chatwoot" } },
    { key: "POSTGRES_USERNAME", value: { type: "fixed", value: "postgres" } },
    { key: "POSTGRES_PASSWORD", value: { type: "generatedSecret", bytes: 16 } },
    { key: "REDIS_URL", value: { type: "fixed", value: "redis://chatwoot-redis:6379" } },
    { key: "ENABLE_ACCOUNT_SIGNUP", value: { type: "fixed", value: "false" } },
    { key: "ACTIVE_STORAGE_SERVICE", value: { type: "fixed", value: "local" } },
    { key: "SMTP_ADDRESS", value: { type: "empty" } },
    { key: "SMTP_PORT", value: { type: "fixed", value: "587" } },
    { key: "SMTP_USERNAME", value: { type: "empty" } },
    { key: "SMTP_PASSWORD", value: { type: "empty" } },
    { key: "SMTP_AUTHENTICATION", value: { type: "fixed", value: "plain" } },
    { key: "SMTP_ENABLE_STARTTLS_AUTO", value: { type: "fixed", value: "true" } },
    { key: "MAILER_SENDER_EMAIL", value: { type: "empty" } },
    { key: "SMTP_DOMAIN", value: { type: "empty" } },
  ],
  // The upstream file also bind-mounts ./init-vector.sql into Postgres; that's
  // dropped (bind mounts are rejected by validateComposeSafety) and not needed:
  // Chatwoot's own migrations enable pgvector, and POSTGRES_USERNAME is the
  // superuser that's allowed to.
  composeYaml: `version: '3'

x-base-config: &base-config
  image: chatwoot/chatwoot:v4.20.0
  volumes:
    - chatwoot-storage:/app/storage
  environment:
    - FRONTEND_URL=\${FRONTEND_URL}
    - SECRET_KEY_BASE=\${SECRET_KEY_BASE}
    - RAILS_ENV=\${RAILS_ENV}
    - NODE_ENV=\${NODE_ENV}
    - INSTALLATION_ENV=\${INSTALLATION_ENV}
    - RAILS_LOG_TO_STDOUT=\${RAILS_LOG_TO_STDOUT}
    - LOG_LEVEL=\${LOG_LEVEL}
    - DEFAULT_LOCALE=\${DEFAULT_LOCALE}
    - POSTGRES_HOST=\${POSTGRES_HOST}
    - POSTGRES_PORT=\${POSTGRES_PORT}
    - POSTGRES_DATABASE=\${POSTGRES_DATABASE}
    - POSTGRES_USERNAME=\${POSTGRES_USERNAME}
    - POSTGRES_PASSWORD=\${POSTGRES_PASSWORD}
    - REDIS_URL=\${REDIS_URL}
    - ENABLE_ACCOUNT_SIGNUP=\${ENABLE_ACCOUNT_SIGNUP}
    - ACTIVE_STORAGE_SERVICE=\${ACTIVE_STORAGE_SERVICE}
    - SMTP_ADDRESS=\${SMTP_ADDRESS}
    - SMTP_PORT=\${SMTP_PORT}
    - SMTP_USERNAME=\${SMTP_USERNAME}
    - SMTP_PASSWORD=\${SMTP_PASSWORD}
    - SMTP_AUTHENTICATION=\${SMTP_AUTHENTICATION}
    - SMTP_ENABLE_STARTTLS_AUTO=\${SMTP_ENABLE_STARTTLS_AUTO}
    - MAILER_SENDER_EMAIL=\${MAILER_SENDER_EMAIL}
    - SMTP_DOMAIN=\${SMTP_DOMAIN}

services:
  chatwoot-rails:
    <<: *base-config
    depends_on:
      chatwoot-postgres:
        condition: service_started
      chatwoot-redis:
        condition: service_started
    entrypoint: docker/entrypoints/rails.sh
    command: ['bundle', 'exec', 'sh', '-c', 'rails db:chatwoot_prepare && rails s -p 3000 -b 0.0.0.0']
    restart: always

  chatwoot-sidekiq:
    <<: *base-config
    depends_on:
      chatwoot-postgres:
        condition: service_started
      chatwoot-redis:
        condition: service_started
    command: ['bundle', 'exec', 'sidekiq', '-C', 'config/sidekiq.yml']
    restart: always

  chatwoot-postgres:
    image: pgvector/pgvector:pg14
    restart: always
    volumes:
      - chatwoot-postgres-data:/var/lib/postgresql/data
    environment:
      - POSTGRES_DB=\${POSTGRES_DATABASE}
      - POSTGRES_USER=\${POSTGRES_USERNAME}
      - POSTGRES_PASSWORD=\${POSTGRES_PASSWORD}

  chatwoot-redis:
    image: redis:alpine
    restart: always
    volumes:
      - chatwoot-redis-data:/data

volumes:
  chatwoot-storage:
  chatwoot-postgres-data:
  chatwoot-redis-data:
`,
};
