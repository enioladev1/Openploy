import "server-only";
import type { TemplateDefinition } from "./types";

// Gitea's rootless image (runs as an unprivileged user) with PostgreSQL, the
// database Gitea's docs recommend for anything beyond a trial. Settings go in
// as GITEA__section__KEY variables, which the image writes to app.ini.
// - SECRET_KEY is generated and given at first start, which also locks the web
//   installer (INSTALL_LOCK) - otherwise the first visitor would run it.
// - HTTP only: the platform's proxy only carries web traffic, so SSH clone is
//   switched off and repositories are cloned over https.
// - The first account to register becomes the administrator, so register right
//   after deploy and then set DISABLE_REGISTRATION to "true".
// - Services prefixed gitea-*, because the exposed one also joins platform_internal.
export const giteaTemplate: TemplateDefinition = {
  id: "gitea",
  exposedInnerService: "gitea",
  exposedPort: 3000,
  envVars: [
    { key: "GITEA_DOMAIN", value: { type: "domainHost" } },
    { key: "GITEA_ROOT_URL", value: { type: "domainTemplate", value: "https://{host}/" } },
    { key: "GITEA_SECRET_KEY", value: { type: "generatedSecret", bytes: 32 } },
    { key: "POSTGRES_PASSWORD", value: { type: "generatedSecret", bytes: 16 } },
    { key: "DISABLE_REGISTRATION", value: { type: "fixed", value: "false" } },
  ],
  composeYaml: `services:
  gitea-db:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: gitea
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
      POSTGRES_DB: gitea
    restart: unless-stopped
    volumes:
      - db-data:/var/lib/postgresql/data

  gitea:
    image: gitea/gitea:28.5.0-rootless
    depends_on:
      - gitea-db
    environment:
      GITEA__database__DB_TYPE: postgres
      GITEA__database__HOST: gitea-db:5432
      GITEA__database__NAME: gitea
      GITEA__database__USER: gitea
      GITEA__database__PASSWD: \${POSTGRES_PASSWORD}
      GITEA__server__DOMAIN: \${GITEA_DOMAIN}
      GITEA__server__ROOT_URL: \${GITEA_ROOT_URL}
      GITEA__server__DISABLE_SSH: "true"
      GITEA__security__INSTALL_LOCK: "true"
      GITEA__security__SECRET_KEY: \${GITEA_SECRET_KEY}
      GITEA__service__DISABLE_REGISTRATION: \${DISABLE_REGISTRATION}
    restart: unless-stopped
    volumes:
      - gitea-data:/var/lib/gitea
      - gitea-config:/etc/gitea

volumes:
  db-data:
  gitea-data:
  gitea-config:
`,
};
