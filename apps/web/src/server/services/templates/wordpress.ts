import "server-only";
import type { TemplateDefinition } from "./types";

// WordPress's official Docker image (Apache + PHP) with MariaDB, as in the
// image's own docs. Generated database passwords; services prefixed
// wordpress-* because the exposed one also joins platform_internal.
// The image adds the X-Forwarded-Proto handling itself whenever a WORDPRESS_*
// variable is set, so https termination at the proxy needs nothing extra. The
// install screen (site title, admin account) is reached on first visit: the
// first person to open the URL creates the admin, so open it right after deploy.
export const wordpressTemplate: TemplateDefinition = {
  id: "wordpress",
  exposedInnerService: "wordpress",
  exposedPort: 80,
  envVars: [
    { key: "MARIADB_ROOT_PASSWORD", value: { type: "generatedSecret", bytes: 16 } },
    { key: "WORDPRESS_DB_PASSWORD", value: { type: "generatedSecret", bytes: 16 } },
  ],
  composeYaml: `services:
  wordpress-db:
    image: mariadb:11.8.10
    environment:
      MARIADB_ROOT_PASSWORD: \${MARIADB_ROOT_PASSWORD}
      MARIADB_DATABASE: wordpress
      MARIADB_USER: wordpress
      MARIADB_PASSWORD: \${WORDPRESS_DB_PASSWORD}
    restart: unless-stopped
    volumes:
      - db-data:/var/lib/mysql

  wordpress:
    image: wordpress:7.2.0-apache
    depends_on:
      - wordpress-db
    environment:
      WORDPRESS_DB_HOST: wordpress-db
      WORDPRESS_DB_NAME: wordpress
      WORDPRESS_DB_USER: wordpress
      WORDPRESS_DB_PASSWORD: \${WORDPRESS_DB_PASSWORD}
    restart: unless-stopped
    volumes:
      - wordpress-data:/var/www/html

volumes:
  db-data:
  wordpress-data:
`,
};
