import { eq } from "drizzle-orm";
import { applicationServices, composeServices, databaseServices, services } from "@openploy/db";
import { setServiceResourceLimits } from "@openploy/docker";
import { JOB_CHECK_SERVICE_RUN_STATE, type UpdateServiceResourcesJob } from "@openploy/shared";
import { enqueueJob } from "@openploy/queue";
import { db } from "../db";
import { resolveServiceTargets } from "../service-targets";

async function readLimits(serviceId: string, type: "application" | "database" | "compose") {
  const row =
    type === "application"
      ? await db.query.applicationServices.findFirst({ where: eq(applicationServices.serviceId, serviceId) })
      : type === "database"
        ? await db.query.databaseServices.findFirst({ where: eq(databaseServices.serviceId, serviceId) })
        : await db.query.composeServices.findFirst({ where: eq(composeServices.serviceId, serviceId) });
  return row ? { cpuLimit: row.cpuLimit, memoryLimitMb: row.memoryLimitMb } : null;
}

/**
 * Applies a service's saved CPU/memory limits to its running containers. The
 * job only names the service - the limits come from the database, so a queued
 * job can't carry a number the web app didn't validate and save.
 *
 * A service that was never deployed has nothing running to change; its saved
 * limits are picked up by its first deploy. A compose stack gets the same cap
 * on each of its containers.
 */
export async function processUpdateServiceResourcesJob(job: UpdateServiceResourcesJob): Promise<void> {
  const service = await db.query.services.findFirst({ where: eq(services.id, job.serviceId) });
  if (!service) return;

  const limits = await readLimits(service.id, service.type);
  if (!limits) return;

  const targets = await resolveServiceTargets(service.id);
  if (targets.kind === "none") return;
  const names = targets.kind === "single" ? [targets.name] : targets.names;

  // One at a time: each update restarts that container, and a stack's database
  // shouldn't be restarting alongside the app that depends on it.
  for (const name of names) {
    await setServiceResourceLimits(name, limits);
  }

  // The restart briefly takes the app out of "running"; re-check so the status badge catches up.
  const primary = targets.kind === "single" ? targets.name : targets.primary;
  if (primary) {
    await enqueueJob(
      JOB_CHECK_SERVICE_RUN_STATE,
      { serviceId: service.id, serviceName: primary, attempt: 1 },
      { startAfterSeconds: 10 },
    );
  }
}
