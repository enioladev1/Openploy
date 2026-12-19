import "server-only";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getOrgScopedService } from "@openploy/db";
import { rollbackDeploymentInputSchema, triggerDeploymentInputSchema } from "@openploy/shared";
import { cancelDeployment, getDeployment, listDeployments, triggerManualDeployment } from "../../services/deployment-service";
import { getRollbackTargetImages, requestRollback } from "../../services/rollback-service";
import { db } from "../../db";
import { protectedProcedure, router, writeProcedure } from "../trpc";

async function requireOrgScopedService(organizationId: string, serviceId: string) {
  const service = await getOrgScopedService(db, organizationId, serviceId);
  if (!service) throw new TRPCError({ code: "NOT_FOUND", message: "Service not found" });
  return service;
}

export const deploymentsRouter = router({
  list: protectedProcedure
    .input(z.object({ serviceId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const service = await requireOrgScopedService(ctx.auth.organizationId, input.serviceId);
      const [rows, rollbackImages] = await Promise.all([listDeployments(input.serviceId), getRollbackTargetImages(service)]);
      return rows.map((row) => ({
        ...row,
        isCurrent: row.id === service.currentDeploymentId,
        // Any version whose image is one of the app's kept earlier versions (see rollback-service.ts).
        canRollback: row.status === "success" && row.imageTag !== null && rollbackImages.has(row.imageTag),
      }));
    }),

  get: protectedProcedure
    .input(z.object({ serviceId: z.string().uuid(), deploymentId: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      await requireOrgScopedService(ctx.auth.organizationId, input.serviceId);
      return getDeployment(input.serviceId, input.deploymentId);
    }),

  trigger: writeProcedure.input(triggerDeploymentInputSchema).mutation(async ({ ctx, input }) => {
    await requireOrgScopedService(ctx.auth.organizationId, input.serviceId);
    return triggerManualDeployment(input.serviceId, ctx.auth.userId, input.idempotencyKey);
  }),

  rollback: writeProcedure.input(rollbackDeploymentInputSchema).mutation(async ({ ctx, input }) => {
    const service = await requireOrgScopedService(ctx.auth.organizationId, input.serviceId);
    return requestRollback(ctx.auth.organizationId, service, ctx.auth.userId, input.deploymentId, input.idempotencyKey);
  }),

  cancel: writeProcedure
    .input(z.object({ serviceId: z.string().uuid(), deploymentId: z.string().uuid() }))
    .mutation(async ({ ctx, input }) => {
      await requireOrgScopedService(ctx.auth.organizationId, input.serviceId);
      return cancelDeployment(input.serviceId, input.deploymentId);
    }),
});
