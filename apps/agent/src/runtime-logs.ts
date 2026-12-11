import { streamServiceLogs, type LogStreamHandle } from "@openploy/docker";
import { createLogWriter } from "./log-writer";

// How long a tail keeps looking for a container that isn't running yet (a
// first image pull, a slow healthcheck-gated start, a crash-restart loop)
// before giving up. Reload/Start/Deploy all start a fresh tail.
const ATTACH_TIMEOUT_MS = 15 * 60 * 1000;
const ATTACH_POLL_MS = 3000;

interface ActiveTail {
  cancelled: boolean;
  handle: LogStreamHandle | null;
}

const activeTails = new Map<string, ActiveTail>();

/**
 * The inner service name of a compose stack's Swarm service
 * (`stack-<serviceId>_<inner>` -> `<inner>`), stored on each runtime line so
 * the Container logs tab can show one inner service at a time. Null for an
 * application or database, which only ever has the one container.
 */
export function composeLogSource(serviceName: string): string | null {
  const match = /^stack-[0-9a-f-]+_(.+)$/.exec(serviceName);
  return match?.[1] ?? null;
}

/**
 * At most one live tail per Swarm service name. Redeploying a service starts
 * a fresh tail (new deploymentId to attribute lines to) and stops the old one
 * first, so tails never accumulate across repeated deploys.
 *
 * Never throws and never blocks the caller on the container: a service whose
 * container doesn't exist yet is the normal state right after `docker stack
 * deploy` (Swarm creates tasks in the background), and treating that as an
 * error is what used to fail a perfectly healthy deployment. The tail waits
 * for the container in the background instead, and follows the service
 * across container restarts - a crash-looping container's output is exactly
 * what the user needs to see.
 *
 * since is 0 (the container's own beginning) for each new container, so its
 * startup lines aren't truncated; re-attaching to the SAME container (its
 * stream dropped) resumes from when that stream ended instead of replaying.
 */
export function startRuntimeLogTail(serviceName: string, deploymentId: string, redact: (line: string) => string): void {
  stopRuntimeLogTail(serviceName);

  const tail: ActiveTail = { cancelled: false, handle: null };
  activeTails.set(serviceName, tail);

  const writer = createLogWriter(deploymentId, redact);
  const source = composeLogSource(serviceName);
  let lastContainerId: string | null = null;
  let endedAtSeconds = 0;

  const onLine = (entry: { line: string }) => {
    // Fire-and-forget by design (this callback can't be async), but a failed
    // write - e.g. the deployment/service was deleted out from under a
    // still-running tail - must never become an unhandled rejection: that
    // crashes the whole agent process, taking every other service's job
    // processing down with it.
    writer.write("runtime", entry.line, { source }).catch((err) => {
      console.error(`[runtime-logs] failed to write a log line for "${serviceName}":`, err);
    });
  };

  const attach = async (): Promise<void> => {
    const deadline = Date.now() + ATTACH_TIMEOUT_MS;
    while (!tail.cancelled && Date.now() < deadline) {
      const handle = await streamServiceLogs(serviceName, onLine, {
        since: (containerId) => (containerId === lastContainerId ? endedAtSeconds : 0),
        onEnd: () => {
          endedAtSeconds = Math.floor(Date.now() / 1000);
          tail.handle = null;
          // Delayed: a container that just stopped can still be listed for a
          // moment, and its stream ends again the instant it's reopened.
          if (!tail.cancelled) setTimeout(() => void attach(), ATTACH_POLL_MS);
        },
      }).catch((err) => {
        console.error(`[runtime-logs] failed to attach to "${serviceName}":`, err);
        return null;
      });

      if (handle) {
        if (tail.cancelled) handle.stop();
        else {
          lastContainerId = handle.containerId;
          tail.handle = handle;
        }
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, ATTACH_POLL_MS));
    }
  };

  void attach();
}

/** Tails every service of a compose stack, each line tagged with its inner service name. */
export function startStackLogTails(serviceNames: string[], deploymentId: string, redact: (line: string) => string): void {
  for (const name of serviceNames) startRuntimeLogTail(name, deploymentId, redact);
}

export function stopRuntimeLogTail(serviceName: string): void {
  const tail = activeTails.get(serviceName);
  if (!tail) return;
  tail.cancelled = true;
  tail.handle?.stop();
  activeTails.delete(serviceName);
}

/** Stops every tail belonging to one compose stack - including inner services the caller can no longer name. */
export function stopStackLogTails(stackName: string): void {
  for (const name of [...activeTails.keys()]) {
    if (name.startsWith(`${stackName}_`)) stopRuntimeLogTail(name);
  }
}
