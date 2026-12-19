import { and, eq } from "drizzle-orm";
import { applicationServices, deployments, services } from "@openploy/db";
import { createOrUpdateService } from "@openploy/docker";
import { envSnapshotSchema, isServiceImageTag, type EnvSnapshot, type RollbackApplicationJob } from "@openploy/shared";
import { db } from "../db";
import { isDeploymentCanceled } from "../deployment-cancellation";
import { loadDecryptedEnvVars, loadEnvVarsFromSnapshot } from "../env-vars";
import { createLogWriter } from "../log-writer";
import { notifyServiceEvent } from "../notifications";
import { buildRedactor } from "../redact";
import { finalizeServiceRunState, resolveRuntimeStatusChangedAt } from "../service-lifecycle";
import { syncDomainsForService } from "../traefik-sync";

/**
 * Puts an application back on an earlier version: its image, and the runtime
 * variables it ran with. Nothing is built - the image already exists, locally
 * or in the internal registry (createOrUpdateService pulls it if it's gone from
 * this host). The saved variables on the service are left as they are; only
 * what runs changes, so the next normal deploy still uses them.
 *
 * Everything this trusts comes from the database, not the job: the job only
 * names the new deployment row, and that row names the one to restore. Both
 * are re-checked here, because a queued job can outlive the request that made it.
 */
export async function processRollbackApplicationJob(job: RollbackApplicationJob): Promise<void> {
  const deployment = await db.query.deployments.findFirst({ where: eq(deployments.id, job.deploymentId) });
  if (!deployment) throw new Error(`Deployment not found: ${job.deploymentId}`);

  // Same atomic claim as a normal deploy: a redelivered job must not run twice.
  const [claimed] = await db
    .update(deployments)
    .set({ status: "building", startedAt: new Date() })
    .where(and(eq(deployments.id, deployment.id), eq(deployments.status, "queued")))
    .returning();
  if (!claimed) {
    console.log(`[rollback-application] deployment ${deployment.id} already claimed (status was "${deployment.status}") - skipping duplicate delivery`);
    return;
  }

  // Filled in once the variables are resolved, so every log line from then on is redacted.
  let secretValues: string[] = [];
  // Until the service is actually updated, a failure leaves the running app exactly as it was.
  let serviceTouched = false;

  try {
    if (deployment.triggeredBy !== "rollback" || !deployment.rollbackOfDeploymentId) {
      throw new Error("This deployment is not a rollback");
    }
    const target = await db.query.deployments.findFirst({ where: eq(deployments.id, deployment.rollbackOfDeploymentId) });
    if (!target || target.serviceId !== deployment.serviceId) throw new Error("The version to roll back to was not found");
    if (target.status !== "success" || !target.imageTag) throw new Error("That version never deployed successfully, so it can't be restored");
    if (!isServiceImageTag(deployment.serviceId, target.imageTag)) {
      throw new Error("That version's image does not belong to this service");
    }

    const appService = await db.query.applicationServices.findFirst({
      where: eq(applicationServices.serviceId, deployment.serviceId),
    });
    if (!appService) throw new Error("Application service configuration not found");

    // Variables from back then. A deployment from before snapshots existed has
    // none, so the current ones are used (and the log says so). A snapshot that
    // is there but unreadable is an error - quietly running with different
    // variables than the user expects is worse than not rolling back.
    let runtime: Record<string, string>;
    let snapshotToStore: EnvSnapshot;
    let usedCurrentVariables = false;
    if (target.envSnapshot === null) {
      const current = await loadDecryptedEnvVars(deployment.serviceId);
      runtime = current.runtime;
      secretValues = current.secretValues;
      snapshotToStore = current.runtimeSnapshot;
      usedCurrentVariables = true;
    } else {
      const parsed = envSnapshotSchema.safeParse(target.envSnapshot);
      if (!parsed.success) throw new Error("The variables saved with that version could not be read");
      const restored = await loadEnvVarsFromSnapshot(parsed.data);
      runtime = restored.runtime;
      secretValues = restored.secretValues;
      snapshotToStore = parsed.data;
    }

    const logWriter = createLogWriter(deployment.id, buildRedactor(secretValues));
    const version = target.commitSha ? target.commitSha.slice(0, 7) : target.id.slice(0, 8);
    await logWriter.write("build", `Rolling back to version ${version}${target.finishedAt ? ` (deployed ${target.finishedAt.toISOString()})` : ""}`);
    await logWriter.write(
      "build",
      usedCurrentVariables
        ? "That version has no saved variables (it was deployed before they were kept), so the current variables are used"
        : "Using the variables saved with that version",
    );

    // Copy what the restored version was, so the Deployments list shows what is really running.
    await db
      .update(deployments)
      .set({
        commitSha: target.commitSha,
        commitMessage: target.commitMessage,
        commitAuthor: target.commitAuthor,
      })
      .where(eq(deployments.id, deployment.id));

    // Last point where a cancel can still stop this before the service is touched.
    if (await isDeploymentCanceled(deployment.id)) throw new Error("Canceled");

    await db
      .update(deployments)
      .set({ status: "deploying", imageTag: target.imageTag, envSnapshot: snapshotToStore })
      .where(eq(deployments.id, deployment.id));

    const onLine = (line: string) => {
      logWriter.write("build", line).catch((err) => console.error("[rollback-application] failed to write log line:", err));
    };
    const serviceName = `app-${deployment.serviceId}`;
    await createOrUpdateService(
      {
        name: serviceName,
        image: target.imageTag,
        env: runtime,
        networks: ["platform_internal"],
        resources: { cpuLimit: appService.cpuLimit, memoryLimitMb: appService.memoryLimitMb },
      },
      onLine,
    );
    serviceTouched = true;

    await syncDomainsForService(deployment.serviceId, serviceName);

    const redact = buildRedactor(secretValues);
    const finalState = await finalizeServiceRunState(serviceName, deployment.serviceId, deployment.id, redact);
    const runtimeStatusChangedAt = await resolveRuntimeStatusChangedAt(serviceName, finalState);

    await db.update(deployments).set({ status: "success", finishedAt: new Date() }).where(eq(deployments.id, deployment.id));
    await db
      .update(services)
      .set({ currentDeploymentId: deployment.id, runtimeStatus: finalState, runtimeStatusChangedAt })
      .where(eq(services.id, deployment.serviceId));
    await notifyServiceEvent(deployment.serviceId, "deployment_success", {
      durationSeconds: claimed.startedAt ? (Date.now() - claimed.startedAt.getTime()) / 1000 : undefined,
    });
  } catch (err) {
    if (await isDeploymentCanceled(deployment.id)) {
      await createLogWriter(deployment.id, buildRedactor(secretValues)).write("build", "Rollback canceled");
      return;
    }
    const reason = err instanceof Error ? err.message : String(err);
    const logWriter = createLogWriter(deployment.id, buildRedactor(secretValues));
    await logWriter.write(
      "build",
      serviceTouched ? `Rollback failed: ${reason}` : `Rollback failed: ${reason}. The app was not changed and is still running its previous version`,
    );
    await db
      .update(deployments)
      .set({ status: "failed", failureReason: reason.slice(0, 4000), finishedAt: new Date() })
      .where(eq(deployments.id, deployment.id));
    // A failure before the service was touched says nothing about the running
    // app, so its status is left alone (a normal failed deploy does mark it).
    if (serviceTouched) {
      await db
        .update(services)
        .set({ runtimeStatus: "failed", runtimeStatusChangedAt: new Date() })
        .where(eq(services.id, deployment.serviceId));
    }
    await notifyServiceEvent(deployment.serviceId, "deployment_failed");
  }
}
