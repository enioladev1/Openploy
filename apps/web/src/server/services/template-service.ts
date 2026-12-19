import "server-only";
import { eq } from "drizzle-orm";
import { composeServices, getOrgScopedProject, services, users } from "@openploy/db";
import type { DeployTemplateInput } from "@openploy/shared";
import { db } from "../db";
import { NotFoundError } from "../errors";
import { resolveEnvironmentId } from "./environment-service";
import { createComposeServiceShell, setComposeSource, setExposedInnerService } from "./compose-service";
import { generateNipIoDomain } from "./domain-service";
import { setEnvVarsBulk } from "./env-var-service";
import { getTemplateDefinition } from "./templates";
import { resolveTemplateEnvVars, type EnvResolutionContext } from "./templates/resolve-env";

/** Appends -2, -3, ... only if the plain template id is already taken in this environment - most projects deploy a template once. */
async function uniqueServiceName(environmentId: string, base: string): Promise<string> {
  const existing = await db.query.services.findMany({
    where: eq(services.environmentId, environmentId),
    columns: { name: true },
  });
  const taken = new Set(existing.map((row) => row.name));
  if (!taken.has(base)) return base;
  let attempt = 2;
  while (taken.has(`${base}-${attempt}`)) attempt += 1;
  return `${base}-${attempt}`;
}

/**
 * One-click template deploy - creates and fully configures a compose service
 * (source, env vars, domain, exposed inner service) but deliberately does
 * NOT trigger a deployment. The user reviews what got filled in and deploys
 * manually when ready, same as any other compose service - see
 * deployments.trigger.
 */
export async function deployTemplate(organizationId: string, userId: string, input: DeployTemplateInput) {
  const project = await getOrgScopedProject(db, organizationId, input.projectId);
  if (!project) throw new NotFoundError("Project not found");

  const template = getTemplateDefinition(input.templateId);
  const environmentId = await resolveEnvironmentId(input.projectId, input.environmentId);
  const name = await uniqueServiceName(environmentId, template.id);

  const service = await createComposeServiceShell(organizationId, userId, { projectId: input.projectId, environmentId, name }, template.id);

  // Domain first - some templates (n8n) need the generated host as one of
  // their own env var values.
  const domain = await generateNipIoDomain({
    serviceId: service.id,
    targetPort: template.exposedPort,
    enableTls: true,
  });
  if (!domain) throw new Error("Failed to generate a domain for this template");

  if (template.envVars.length > 0) {
    const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { email: true } });
    const context: EnvResolutionContext = { domainHost: domain.host, userEmail: user?.email ?? "", now: new Date() };
    const entries = resolveTemplateEnvVars(template.envVars, context);
    await setEnvVarsBulk(organizationId, userId, { serviceId: service.id, scope: "runtime", entries });
  }

  await setComposeSource(organizationId, {
    serviceId: service.id,
    sourceType: "raw",
    rawComposeContent: template.composeYaml,
  });
  await setExposedInnerService(service.id, template.exposedInnerService);
  if (template.files && template.files.length > 0) {
    await db
      .update(composeServices)
      .set({ templateFiles: template.files })
      .where(eq(composeServices.serviceId, service.id));
  }

  return service;
}
