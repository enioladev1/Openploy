import { z } from "zod";

/** The environment every project starts with, and the one a service lands in when none is named. */
export const DEFAULT_ENVIRONMENT_NAME = "production";
export const MAX_ENVIRONMENTS_PER_PROJECT = 20;

// Letters and digits first, then spaces . _ - allowed: readable in a dropdown
// and in a URL, no markup or control characters.
export const environmentNameSchema = z
  .string()
  .trim()
  .min(1, "Give the environment a name")
  .max(60, "Use 60 characters or fewer")
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u, "Use letters, numbers, spaces, dots, dashes and underscores");

export const createEnvironmentInputSchema = z.object({
  projectId: z.string().uuid(),
  name: environmentNameSchema,
});
export type CreateEnvironmentInput = z.infer<typeof createEnvironmentInputSchema>;

export const renameEnvironmentInputSchema = z.object({
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
  name: environmentNameSchema,
});
export type RenameEnvironmentInput = z.infer<typeof renameEnvironmentInputSchema>;

export const deleteEnvironmentInputSchema = z.object({
  projectId: z.string().uuid(),
  environmentId: z.string().uuid(),
});
export type DeleteEnvironmentInput = z.infer<typeof deleteEnvironmentInputSchema>;

/** Smallest slice of a CPU / memory a service can be given - below this most images won't even start. */
export const MIN_CPU_LIMIT = 0.1;
export const MIN_MEMORY_LIMIT_MB = 64;

/**
 * CPU in cores (0.5 = half a core) and memory in MB. null means "no cap from
 * the platform" - only meaningful for a compose stack; an application or a
 * database must always have both (the service layer refuses null for them).
 * The upper bounds here are only sanity limits - the server also checks the
 * values against what the machine actually has.
 */
export const updateServiceResourcesInputSchema = z.object({
  serviceId: z.string().uuid(),
  cpuLimit: z.number().min(MIN_CPU_LIMIT).max(512).nullable(),
  memoryLimitMb: z.number().int().min(MIN_MEMORY_LIMIT_MB).max(8_388_608).nullable(),
});
export type UpdateServiceResourcesInput = z.infer<typeof updateServiceResourcesInputSchema>;
