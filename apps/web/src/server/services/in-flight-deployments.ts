import "server-only";
import { desc, inArray } from "drizzle-orm";
import { deployments } from "@openploy/db";
import { db } from "../db";

// Same set as deployment-service.ts / project-service.ts use for "a deploy is
// in progress right now" - a service's own runtimeStatus can't show that.
const IN_FLIGHT_DEPLOYMENT_STATUSES = new Set(["queued", "building", "deploying"]);

/** Ids of the given services whose latest deployment hasn't finished yet - one query for the whole batch. */
export async function getInFlightServiceIds(serviceIds: string[]): Promise<Set<string>> {
  if (serviceIds.length === 0) return new Set();

  const latestDeployments = await db
    .selectDistinctOn([deployments.serviceId], { serviceId: deployments.serviceId, status: deployments.status })
    .from(deployments)
    .where(inArray(deployments.serviceId, serviceIds))
    .orderBy(deployments.serviceId, desc(deployments.createdAt));

  return new Set(
    latestDeployments.filter((d) => IN_FLIGHT_DEPLOYMENT_STATUSES.has(d.status)).map((d) => d.serviceId),
  );
}
