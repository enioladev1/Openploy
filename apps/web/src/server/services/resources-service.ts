import "server-only";
import { eq } from "drizzle-orm";
import { applicationServices, composeServices, databaseServices } from "@openploy/db";
import type { services } from "@openploy/db";
import { JOB_UPDATE_SERVICE_RESOURCES, type UpdateServiceResourcesInput } from "@openploy/shared";
import { enqueueJob } from "@openploy/queue";
import { logAuditEvent } from "../audit";
import { db } from "../db";
import { NotFoundError, ValidationError } from "../errors";
import { getHostCapacity, type HostCapacity } from "./system-stats-service";

type ServiceRow = typeof services.$inferSelect;

export interface ServiceResources {
  type: ServiceRow["type"];
  /** Cores (0.5 = half a core), or null for a compose stack with no cap. */
  cpuLimit: number | null;
  memoryLimitMb: number | null;
  host: HostCapacity;
  /** Compose only: the limit is per container, not for the whole stack. */
  perContainer: boolean;
}

async function readLimits(service: ServiceRow): Promise<{ cpuLimit: number | null; memoryLimitMb: number | null }> {
  if (service.type === "application") {
    const row = await db.query.applicationServices.findFirst({ where: eq(applicationServices.serviceId, service.id) });
    if (!row) throw new NotFoundError("Application configuration not found");
    return { cpuLimit: row.cpuLimit, memoryLimitMb: row.memoryLimitMb };
  }
  if (service.type === "database") {
    const row = await db.query.databaseServices.findFirst({ where: eq(databaseServices.serviceId, service.id) });
    if (!row) throw new NotFoundError("Database configuration not found");
    return { cpuLimit: row.cpuLimit, memoryLimitMb: row.memoryLimitMb };
  }
  const row = await db.query.composeServices.findFirst({ where: eq(composeServices.serviceId, service.id) });
  if (!row) throw new NotFoundError("Compose configuration not found");
  return { cpuLimit: row.cpuLimit, memoryLimitMb: row.memoryLimitMb };
}

/** Callers must have resolved `service` through getOrgScopedService. */
export async function getServiceResources(service: ServiceRow): Promise<ServiceResources> {
  const [limits, host] = await Promise.all([readLimits(service), getHostCapacity()]);
  return { type: service.type, ...limits, host, perContainer: service.type === "compose" };
}

/**
 * Saves a service's CPU/memory caps and asks the agent to apply them to its
 * running containers (which restarts them - Swarm replaces a task whose
 * resources change). Callers must have resolved `service` through
 * getOrgScopedService - that is the org-isolation check.
 *
 * An application or a database must always keep both caps (the platform's
 * "no unbounded workload" rule); only a compose stack may clear them. Neither
 * can ask for more than the machine has: these are ceilings, not reservations,
 * so several services may add up to more than the machine - they only compete
 * when they are all busy at once - but a single one can't be granted what
 * doesn't exist.
 */
export async function updateServiceResources(
  organizationId: string,
  actorUserId: string,
  service: ServiceRow,
  input: UpdateServiceResourcesInput,
) {
  if (service.type !== "compose" && (input.cpuLimit === null || input.memoryLimitMb === null)) {
    throw new ValidationError("Set both a CPU and a memory limit - an application or database can't run without one");
  }

  const host = await getHostCapacity();
  if (input.cpuLimit !== null && input.cpuLimit > host.cpuCores) {
    throw new ValidationError(`This server has ${host.cpuCores} CPU${host.cpuCores === 1 ? "" : "s"}, so a service can't be given more than that`);
  }
  if (input.memoryLimitMb !== null && input.memoryLimitMb > host.memoryMb) {
    throw new ValidationError(`This server has ${host.memoryMb} MB of memory, so a service can't be given more than that`);
  }

  const before = await readLimits(service);
  const values = { cpuLimit: input.cpuLimit, memoryLimitMb: input.memoryLimitMb };

  await db.transaction(async (tx) => {
    // An application or database never has null here (checked above).
    if (service.type === "application") {
      await tx
        .update(applicationServices)
        .set({ cpuLimit: input.cpuLimit!, memoryLimitMb: input.memoryLimitMb! })
        .where(eq(applicationServices.serviceId, service.id));
    } else if (service.type === "database") {
      await tx
        .update(databaseServices)
        .set({ cpuLimit: input.cpuLimit!, memoryLimitMb: input.memoryLimitMb! })
        .where(eq(databaseServices.serviceId, service.id));
    } else {
      await tx.update(composeServices).set(values).where(eq(composeServices.serviceId, service.id));
    }
    await logAuditEvent(tx, {
      organizationId,
      actorUserId,
      action: "service.update_resources",
      targetType: "service",
      targetId: service.id,
      metadata: { before, after: values },
    });
  });

  await enqueueJob(JOB_UPDATE_SERVICE_RESOURCES, { serviceId: service.id });
  return { success: true };
}
