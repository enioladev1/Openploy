import "server-only";
import type { TemplateDefinition } from "./types";

export const phpmyadminTemplate: TemplateDefinition = {
  id: "phpmyadmin",
  exposedInnerService: "phpmyadmin",
  exposedPort: 80,
  // PMA_ARBITRARY lets the user type any server on the login screen, so no DB
  // connection is configured up front. The limits are pre-filled with the
  // compose file's own defaults so they show up in Environment variables,
  // ready to raise (e.g. UPLOAD_LIMIT for a large SQL import).
  envVars: [
    { key: "UPLOAD_LIMIT", value: { type: "fixed", value: "64M" } },
    { key: "MEMORY_LIMIT", value: { type: "fixed", value: "256M" } },
    { key: "MAX_EXECUTION_TIME", value: { type: "fixed", value: "300" } },
  ],
  composeYaml: `services:
  phpmyadmin:
    image: phpmyadmin/phpmyadmin:5.2.3
    environment:
      PMA_ARBITRARY: 1
      UPLOAD_LIMIT: \${UPLOAD_LIMIT:-64M}
      MEMORY_LIMIT: \${MEMORY_LIMIT:-256M}
      MAX_EXECUTION_TIME: \${MAX_EXECUTION_TIME:-300}
`,
};
