import "server-only";
import type { TemplateDefinition } from "./types";

// Single service per pgAdmin's container docs. The initial login is the
// deploying user's own email plus a generated password (both visible in
// Environment variables); pgAdmin only reads them on first start.
export const pgadminTemplate: TemplateDefinition = {
  id: "pgadmin",
  exposedInnerService: "pgadmin",
  exposedPort: 80,
  envVars: [
    { key: "PGADMIN_DEFAULT_EMAIL", value: { type: "userEmail" } },
    { key: "PGADMIN_DEFAULT_PASSWORD", value: { type: "generatedSecret", bytes: 12 } },
  ],
  composeYaml: `services:
  pgadmin:
    image: dpage/pgadmin4:9.20
    environment:
      PGADMIN_DEFAULT_EMAIL: \${PGADMIN_DEFAULT_EMAIL}
      PGADMIN_DEFAULT_PASSWORD: \${PGADMIN_DEFAULT_PASSWORD}
      # No local mail server - pgAdmin's built-in Postfix is only for password-reset emails.
      PGADMIN_DISABLE_POSTFIX: "true"
    volumes:
      - pgadmin-data:/var/lib/pgadmin

volumes:
  pgadmin-data:
`,
};
