/**
 * One health "bucket" per thing a user would act on differently. Runtime
 * status alone can't show an in-flight deploy (it stays "unknown" until a
 * first deploy finishes, and stays "running" through a redeploy), so callers
 * pass isDeploying too - same rule as the project canvas.
 */
export type HealthBucket = "running" | "deploying" | "failed" | "stopped" | "idle";

export interface HealthInput {
  runtimeStatus: string;
  isDeploying: boolean;
}

/** Left-to-right order of the status strip: healthy first, never-deployed last. */
export const HEALTH_BUCKET_ORDER: HealthBucket[] = ["running", "deploying", "failed", "stopped", "idle"];

/** Order for lists: what needs a look comes first. */
const ATTENTION_ORDER: Record<HealthBucket, number> = { failed: 0, deploying: 1, running: 2, stopped: 3, idle: 4 };

export const HEALTH_BUCKET_LABELS: Record<HealthBucket, string> = {
  running: "Running",
  deploying: "Deploying",
  failed: "Failed",
  stopped: "Stopped",
  // runtimeStatus is only ever "unknown" before a service's first deploy has finished.
  idle: "Not deployed",
};

export function healthBucket({ runtimeStatus, isDeploying }: HealthInput): HealthBucket {
  if (isDeploying) return "deploying";
  switch (runtimeStatus) {
    case "running":
      return "running";
    case "pending":
      return "deploying";
    case "failed":
      return "failed";
    case "stopped":
      return "stopped";
    default:
      return "idle";
  }
}

export function countByHealth(services: HealthInput[]): Record<HealthBucket, number> {
  const counts: Record<HealthBucket, number> = { running: 0, deploying: 0, failed: 0, stopped: 0, idle: 0 };
  for (const service of services) counts[healthBucket(service)] += 1;
  return counts;
}

/** Stable: services in the same bucket keep their incoming order. */
export function sortByAttention<T extends HealthInput>(services: T[]): T[] {
  return services
    .map((service, index) => ({ service, index }))
    .sort((a, b) => ATTENTION_ORDER[healthBucket(a.service)] - ATTENTION_ORDER[healthBucket(b.service)] || a.index - b.index)
    .map(({ service }) => service);
}

/** Strip order: grouped by bucket so the colors read as blocks, not noise. */
export function sortForStrip<T extends HealthInput>(services: T[]): T[] {
  return services
    .map((service, index) => ({ service, index }))
    .sort(
      (a, b) =>
        HEALTH_BUCKET_ORDER.indexOf(healthBucket(a.service)) - HEALTH_BUCKET_ORDER.indexOf(healthBucket(b.service)) ||
        a.index - b.index,
    )
    .map(({ service }) => service);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * One plain sentence for the page header, e.g. "All 4 services running",
 * "3 of 5 running · 1 failed · 1 deploying". Only names what's non-zero.
 */
export function describeHealth(counts: Record<HealthBucket, number>): string {
  const total = HEALTH_BUCKET_ORDER.reduce((sum, bucket) => sum + counts[bucket], 0);
  if (total === 0) return "No services yet";
  if (counts.running === total) return total === 1 ? "1 service, running" : `All ${total} services running`;

  const parts = [counts.running > 0 ? `${counts.running} of ${total} running` : `${plural(total, "service")}`];
  if (counts.failed > 0) parts.push(`${counts.failed} failed`);
  if (counts.deploying > 0) parts.push(`${counts.deploying} deploying`);
  if (counts.stopped > 0) parts.push(`${counts.stopped} stopped`);
  if (counts.idle > 0) parts.push(`${counts.idle} not deployed`);
  return parts.join(" · ");
}

/** Compact age for "up 3h" / "failed 2d ago": "<1m", "5m", "3h", "2d". */
export function formatAge(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/**
 * Uptime with every unit that matters, largest first, zeros dropped:
 * "<1m", "14m", "3h 12m", "1d 5m", "2d 4h 30m". Unlike formatAge it never
 * folds hours into days, so 48 hours reads "2d" and 24h 5m reads "1d 5m".
 */
export function formatUptime(ms: number): string {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  if (totalMinutes < 1) return "<1m";
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  return [days > 0 ? `${days}d` : "", hours > 0 ? `${hours}h` : "", minutes > 0 ? `${minutes}m` : ""].filter(Boolean).join(" ");
}
