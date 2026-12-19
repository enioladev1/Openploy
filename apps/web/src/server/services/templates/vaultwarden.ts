import "server-only";
import type { TemplateDefinition } from "./types";

// Single container per Vaultwarden's own docs (vaultwarden/server, port 80,
// data in /data). DOMAIN must be the public https URL - the web vault and the
// apps build links and WebAuthn origins from it.
// - The /admin panel stays OFF: it is only enabled by setting ADMIN_TOKEN, and
//   nothing here needs it. Users can add one later (an Argon2 hash, per the
//   Vaultwarden wiki) from Environment variables.
// - SIGNUPS_ALLOWED starts "true" so the owner can create their account; set it
//   to "false" afterwards, so strangers can't register on a public URL.
export const vaultwardenTemplate: TemplateDefinition = {
  id: "vaultwarden",
  exposedInnerService: "vaultwarden",
  exposedPort: 80,
  envVars: [
    { key: "DOMAIN", value: { type: "domainTemplate", value: "https://{host}" } },
    { key: "SIGNUPS_ALLOWED", value: { type: "fixed", value: "true" } },
  ],
  composeYaml: `services:
  vaultwarden:
    image: vaultwarden/server:1.37.5
    environment:
      DOMAIN: \${DOMAIN}
      SIGNUPS_ALLOWED: \${SIGNUPS_ALLOWED}
    restart: unless-stopped
    volumes:
      - vaultwarden-data:/data

volumes:
  vaultwarden-data:
`,
};
