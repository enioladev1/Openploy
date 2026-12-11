import "server-only";
import type { TemplateDefinition } from "./types";

// Based on DocuSeal's official docker-compose.yml, minus:
// - the caddy service: Openploy's Traefik already terminates TLS and routes the domain;
// - host bind mounts (./docuseal, ./pg_data): named volumes instead;
// - the hard-coded postgres/postgres credentials: a generated password.
// Postgres is named docuseal-postgres, not "postgres", because the exposed
// service also joins platform_internal, where "postgres" is the platform's
// own database.
export const docusealTemplate: TemplateDefinition = {
  id: "docuseal",
  exposedInnerService: "docuseal",
  exposedPort: 3000,
  envVars: [{ key: "POSTGRES_PASSWORD", value: { type: "generatedSecret", bytes: 16 } }],
  composeYaml: `services:
  docuseal:
    image: docuseal/docuseal:3.4.2
    depends_on:
      docuseal-postgres:
        condition: service_healthy
    volumes:
      - docuseal-data:/data/docuseal
    environment:
      - DATABASE_URL=postgresql://postgres:\${POSTGRES_PASSWORD}@docuseal-postgres:5432/docuseal

  docuseal-postgres:
    image: postgres:18
    volumes:
      - docuseal-pg-data:/var/lib/postgresql
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      POSTGRES_DB: docuseal
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres"]
      interval: 5s
      timeout: 5s
      retries: 5

volumes:
  docuseal-data:
  docuseal-pg-data:
`,
};
