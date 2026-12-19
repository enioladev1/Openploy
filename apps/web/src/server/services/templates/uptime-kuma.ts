import "server-only";
import type { TemplateDefinition } from "./types";

// Single container per Uptime Kuma's docs (louislam/uptime-kuma, port 3001,
// SQLite data in /app/data). The Docker socket is deliberately NOT mounted:
// that is only for monitoring local containers and would hand the app control
// of the host. HTTP, TCP, ping, DNS and keyword monitors all work without it.
// The first person to open the URL creates the admin account, so do that right
// after deploying.
export const uptimeKumaTemplate: TemplateDefinition = {
  id: "uptime-kuma",
  exposedInnerService: "uptime-kuma",
  exposedPort: 3001,
  envVars: [],
  composeYaml: `services:
  uptime-kuma:
    image: louislam/uptime-kuma:2.5.13
    restart: unless-stopped
    volumes:
      - uptime-kuma-data:/app/data

volumes:
  uptime-kuma-data:
`,
};
