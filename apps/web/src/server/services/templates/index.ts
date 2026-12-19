import "server-only";
import type { TemplateId } from "@openploy/shared";
import { NotFoundError } from "../../errors";
import { chatwootTemplate } from "./chatwoot";
import { docusealTemplate } from "./docuseal";
import { excalidrawTemplate } from "./excalidraw";
import { glitchtipTemplate } from "./glitchtip";
import { grafanaTemplate } from "./grafana";
import { n8nTemplate } from "./n8n";
import { pgadminTemplate } from "./pgadmin";
import { phpmyadminTemplate } from "./phpmyadmin";
import { supabaseTemplate } from "./supabase";
import { giteaTemplate } from "./gitea";
import { ollamaTemplate } from "./ollama";
import { rabbitmqTemplate } from "./rabbitmq";
import { uptimeKumaTemplate } from "./uptime-kuma";
import { vaultwardenTemplate } from "./vaultwarden";
import { wordpressTemplate } from "./wordpress";
import type { TemplateDefinition } from "./types";

export type { TemplateDefinition, TemplateEnvValue, TemplateEnvVarSpec, TemplateFile } from "./types";

const TEMPLATES: Record<TemplateId, TemplateDefinition> = {
  n8n: n8nTemplate,
  phpmyadmin: phpmyadminTemplate,
  excalidraw: excalidrawTemplate,
  chatwoot: chatwootTemplate,
  pgadmin: pgadminTemplate,
  grafana: grafanaTemplate,
  docuseal: docusealTemplate,
  glitchtip: glitchtipTemplate,
  supabase: supabaseTemplate,
  gitea: giteaTemplate,
  ollama: ollamaTemplate,
  rabbitmq: rabbitmqTemplate,
  "uptime-kuma": uptimeKumaTemplate,
  vaultwarden: vaultwardenTemplate,
  wordpress: wordpressTemplate,
};

export function getTemplateDefinition(id: TemplateId): TemplateDefinition {
  const template = TEMPLATES[id];
  if (!template) throw new NotFoundError(`Unknown template: ${id}`);
  return template;
}
