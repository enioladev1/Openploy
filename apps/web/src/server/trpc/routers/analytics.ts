import "server-only";
import { TRPCError } from "@trpc/server";
import { getOrgScopedService } from "@openploy/db";
import { analyticsOverviewInputSchema, analyticsSettingsInputSchema } from "@openploy/shared";
import { db } from "../../db";
import { getAnalyticsSettings, getServiceAnalytics, updateAnalyticsSettings } from "../../services/analytics-service";
import { ownerProcedure, protectedProcedure, router } from "../trpc";

export const analyticsRouter = router({
  // Any member can see whether analytics is on (the Analytics tab needs it);
  // only an owner can change it, since it restarts the platform's proxy.
  getSettings: protectedProcedure.query(() => getAnalyticsSettings()),

  setSettings: ownerProcedure.input(analyticsSettingsInputSchema).mutation(async ({ ctx, input }) => {
    return updateAnalyticsSettings(ctx.auth.organizationId, ctx.auth.userId, input);
  }),

  overview: protectedProcedure.input(analyticsOverviewInputSchema).query(async ({ ctx, input }) => {
    const service = await getOrgScopedService(db, ctx.auth.organizationId, input.serviceId);
    if (!service) throw new TRPCError({ code: "NOT_FOUND", message: "Service not found" });
    return getServiceAnalytics(service, input);
  }),
});
