import { z } from "zod";

// The catalog of pre-installed one-click templates - deliberately code, not a
// DB table (see template-service.ts on the web side for the actual
// provisioning logic). Adding a new template is a code change + release, not
// something a user configures at runtime.
export const templateIdSchema = z.enum([
  "n8n",
  "phpmyadmin",
  "excalidraw",
  "chatwoot",
  "pgadmin",
  "grafana",
  "docuseal",
  "glitchtip",
  "supabase",
]);
export type TemplateId = z.infer<typeof templateIdSchema>;

export interface TemplateLinks {
  /** Source repository (GitHub, GitLab, ...). */
  source?: string;
  website?: string;
  docs?: string;
}

export interface TemplateCatalogEntry {
  id: TemplateId;
  name: string;
  description: string;
  /**
   * Square image path under /public - client-safe, unlike the actual compose
   * YAML which stays server-only. Optional: without one, the UI falls back to
   * the generic compose icon.
   */
  logo?: string;
  /** The main app image tag the template pins - display only. */
  version: string;
  /** Lowercase labels the picker filters on. */
  tags: string[];
  links: TemplateLinks;
}

export const TEMPLATE_CATALOG: TemplateCatalogEntry[] = [
  {
    id: "n8n",
    name: "n8n",
    description: "Workflow automation - connect apps and APIs without code",
    logo: "/logos/templates/n8n.png",
    version: "1.121.0",
    tags: ["automation", "workflows"],
    links: { source: "https://github.com/n8n-io/n8n", website: "https://n8n.io", docs: "https://docs.n8n.io" },
  },
  {
    id: "phpmyadmin",
    name: "phpMyAdmin",
    description: "Web UI for administering a MySQL/MariaDB database",
    logo: "/logos/templates/phpmyadmin.png",
    version: "5.2.3",
    tags: ["database", "admin"],
    links: {
      source: "https://github.com/phpmyadmin/phpmyadmin",
      website: "https://www.phpmyadmin.net",
      docs: "https://docs.phpmyadmin.net",
    },
  },
  {
    id: "excalidraw",
    name: "Excalidraw",
    description: "Collaborative whiteboard for hand-drawn style diagrams",
    logo: "/logos/templates/excalidraw.jpg",
    version: "latest",
    tags: ["whiteboard", "collaboration"],
    links: {
      source: "https://github.com/excalidraw/excalidraw",
      website: "https://excalidraw.com",
      docs: "https://docs.excalidraw.com",
    },
  },
  {
    id: "chatwoot",
    name: "Chatwoot",
    description: "Customer support inbox for live chat, email and social channels",
    logo: "/logos/templates/chatwoot-icon.png",
    version: "4.20.0",
    tags: ["support", "chat"],
    links: {
      source: "https://github.com/chatwoot/chatwoot",
      website: "https://www.chatwoot.com",
      docs: "https://www.chatwoot.com/docs/self-hosted",
    },
  },
  {
    id: "pgadmin",
    name: "pgAdmin",
    description: "Web UI for administering PostgreSQL databases",
    logo: "/logos/templates/pgadmin.png",
    version: "9.20",
    tags: ["database", "admin"],
    links: {
      source: "https://github.com/pgadmin-org/pgadmin4",
      website: "https://www.pgadmin.org",
      docs: "https://www.pgadmin.org/docs/",
    },
  },
  {
    id: "grafana",
    name: "Grafana",
    description: "Dashboards and alerts for your metrics and logs",
    logo: "/logos/templates/grafana.png",
    version: "13.4.0",
    tags: ["monitoring", "dashboards"],
    links: {
      source: "https://github.com/grafana/grafana",
      website: "https://grafana.com",
      docs: "https://grafana.com/docs/grafana/latest/",
    },
  },
  {
    id: "docuseal",
    name: "DocuSeal",
    description: "Send documents for e-signature and fill PDF forms",
    logo: "/logos/templates/docuseal.png",
    version: "3.4.2",
    tags: ["documents", "e-signature"],
    links: {
      source: "https://github.com/docusealco/docuseal",
      website: "https://www.docuseal.com",
      docs: "https://www.docuseal.com/docs",
    },
  },
  {
    id: "glitchtip",
    name: "GlitchTip",
    description: "Error tracking and uptime monitoring, Sentry-compatible",
    logo: "/logos/templates/glitchtip.png",
    version: "6",
    tags: ["monitoring", "errors"],
    links: {
      source: "https://gitlab.com/glitchtip/glitchtip",
      website: "https://glitchtip.com",
      docs: "https://glitchtip.com/documentation",
    },
  },
  {
    id: "supabase",
    logo: "/logos/templates/supabase.png",
    name: "Supabase",
    description: "Postgres with auth, storage, realtime, edge functions and a dashboard",
    version: "2026.08.03",
    tags: ["database", "backend", "auth"],
    links: {
      source: "https://github.com/supabase/supabase",
      website: "https://supabase.com",
      docs: "https://supabase.com/docs/guides/self-hosting/docker",
    },
  },
];

/** Every tag used in the catalog, sorted - for the picker's filter. */
export const TEMPLATE_TAGS: string[] = [...new Set(TEMPLATE_CATALOG.flatMap((t) => t.tags))].sort();

export const deployTemplateInputSchema = z.object({
  projectId: z.string().uuid(),
  environmentId: z.string().uuid().optional(),
  templateId: templateIdSchema,
});
export type DeployTemplateInput = z.infer<typeof deployTemplateInputSchema>;
