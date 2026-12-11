import "server-only";
import type { TemplateDefinition } from "./types";

// grafana/grafana is the OSS image (grafana-enterprise is Grafana's default
// recommendation, but this platform ships OSS-only templates). Admin password
// is generated; Grafana only applies it on the very first start.
export const grafanaTemplate: TemplateDefinition = {
  id: "grafana",
  exposedInnerService: "grafana",
  exposedPort: 3000,
  envVars: [
    { key: "GF_SERVER_ROOT_URL", value: { type: "domainTemplate", value: "https://{host}/" } },
    { key: "GF_SECURITY_ADMIN_USER", value: { type: "fixed", value: "admin" } },
    { key: "GF_SECURITY_ADMIN_PASSWORD", value: { type: "generatedSecret", bytes: 12 } },
    { key: "GF_USERS_ALLOW_SIGN_UP", value: { type: "fixed", value: "false" } },
  ],
  composeYaml: `services:
  grafana:
    image: grafana/grafana:13.4.0
    environment:
      GF_SERVER_ROOT_URL: \${GF_SERVER_ROOT_URL}
      GF_SECURITY_ADMIN_USER: \${GF_SECURITY_ADMIN_USER}
      GF_SECURITY_ADMIN_PASSWORD: \${GF_SECURITY_ADMIN_PASSWORD}
      GF_USERS_ALLOW_SIGN_UP: \${GF_USERS_ALLOW_SIGN_UP}
    volumes:
      - grafana-storage:/var/lib/grafana

volumes:
  grafana-storage:
`,
};
