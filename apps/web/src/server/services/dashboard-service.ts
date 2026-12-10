import "server-only";
import { count, countDistinct, desc, eq, sql } from "drizzle-orm";
import { composeServices, databaseServices, projects, services } from "@openploy/db";
import { db } from "../db";
import { getInFlightServiceIds } from "./in-flight-deployments";

export async function getDashboardStats(organizationId: string) {
  const [row] = await db
    .select({
      projectCount: countDistinct(projects.id),
      applicationCount: count(sql`case when ${services.type} = 'application' then 1 end`),
      databaseCount: count(sql`case when ${services.type} = 'database' then 1 end`),
      composeCount: count(sql`case when ${services.type} = 'compose' then 1 end`),
      runningCount: count(sql`case when ${services.runtimeStatus} = 'running' then 1 end`),
    })
    .from(projects)
    .leftJoin(services, eq(services.projectId, projects.id))
    .where(eq(projects.organizationId, organizationId));

  const applicationCount = row?.applicationCount ?? 0;
  const databaseCount = row?.databaseCount ?? 0;
  const composeCount = row?.composeCount ?? 0;

  return {
    projectCount: row?.projectCount ?? 0,
    applicationCount,
    databaseCount,
    composeCount,
    serviceCount: applicationCount + databaseCount + composeCount,
    runningCount: row?.runningCount ?? 0,
  };
}

/**
 * Every service in the org with what the dashboard's health strip and list
 * need: its project, icon inputs (engine/templateId), runtime status, and
 * whether a deploy is in flight right now (runtimeStatus can't show that).
 */
export async function getServiceOverview(organizationId: string) {
  const rows = await db
    .select({
      id: services.id,
      name: services.name,
      type: services.type,
      runtimeStatus: services.runtimeStatus,
      runtimeStatusChangedAt: services.runtimeStatusChangedAt,
      projectId: projects.id,
      projectName: projects.name,
      engine: databaseServices.engine,
      templateId: composeServices.templateId,
    })
    .from(services)
    .innerJoin(projects, eq(services.projectId, projects.id))
    .leftJoin(databaseServices, eq(databaseServices.serviceId, services.id))
    .leftJoin(composeServices, eq(composeServices.serviceId, services.id))
    .where(eq(projects.organizationId, organizationId))
    .orderBy(desc(services.runtimeStatusChangedAt));

  const inFlightServiceIds = await getInFlightServiceIds(rows.map((row) => row.id));
  return rows.map((row) => ({ ...row, isDeploying: inFlightServiceIds.has(row.id) }));
}
