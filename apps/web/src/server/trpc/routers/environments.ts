import "server-only";
import { z } from "zod";
import { createEnvironmentInputSchema, deleteEnvironmentInputSchema, renameEnvironmentInputSchema } from "@openploy/shared";
import { createEnvironment, deleteEnvironment, listEnvironments, renameEnvironment } from "../../services/environment-service";
import { getProject } from "../../services/project-service";
import { protectedProcedure, router, writeProcedure } from "../trpc";

// Every procedure resolves the project through the caller's organization first
// (getProject / the service functions' own requireProject), and looks the
// environment up by project AND id - an environment id from another project or
// organization is "not found", never touched.
export const environmentsRouter = router({
  list: protectedProcedure.input(z.object({ projectId: z.string().uuid() })).query(async ({ ctx, input }) => {
    await getProject(ctx.auth.organizationId, input.projectId);
    return listEnvironments(input.projectId);
  }),

  create: writeProcedure
    .input(createEnvironmentInputSchema)
    .mutation(({ ctx, input }) => createEnvironment(ctx.auth.organizationId, ctx.auth.userId, input)),

  rename: writeProcedure
    .input(renameEnvironmentInputSchema)
    .mutation(({ ctx, input }) => renameEnvironment(ctx.auth.organizationId, ctx.auth.userId, input)),

  delete: writeProcedure.input(deleteEnvironmentInputSchema).mutation(async ({ ctx, input }) => {
    await deleteEnvironment(ctx.auth.organizationId, ctx.auth.userId, input);
    return { success: true };
  }),
});
