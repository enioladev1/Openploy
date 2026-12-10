import {
  HEALTH_BUCKET_LABELS,
  HEALTH_BUCKET_ORDER,
  type HealthBucket,
  type HealthInput,
  healthBucket,
  sortForStrip,
} from "@/lib/service-health";
import { cn } from "@/lib/utils";

// Same palette as StatusBadge / the project canvas's status dots.
export const HEALTH_DOT_CLASSES: Record<HealthBucket, string> = {
  running: "bg-emerald-500",
  deploying: "bg-amber-500",
  failed: "bg-destructive",
  stopped: "bg-muted-foreground/50",
  // Never deployed: an unlit light, outline only.
  idle: "bg-transparent ring-1 ring-inset ring-foreground/25",
};

interface StripService extends HealthInput {
  id: string;
  name: string;
}

function describeForScreenReaders(services: StripService[]): string {
  const counts = new Map<HealthBucket, number>();
  for (const service of services) {
    const bucket = healthBucket(service);
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  }
  return HEALTH_BUCKET_ORDER.filter((bucket) => counts.get(bucket))
    .map((bucket) => `${counts.get(bucket)} ${HEALTH_BUCKET_LABELS[bucket].toLowerCase()}`)
    .join(", ");
}

/**
 * One light per service, like the status LEDs on a server rack, grouped by
 * state so the colors read as blocks. Hovering a light names its service.
 */
export function HealthStrip({ services, size = "default" }: { services: StripService[]; size?: "default" | "sm" }) {
  return (
    <div role="img" aria-label={describeForScreenReaders(services)} className={cn("flex flex-wrap", size === "sm" ? "gap-0.5" : "gap-1")}>
      {sortForStrip(services).map((service) => {
        const bucket = healthBucket(service);
        return (
          <span
            key={service.id}
            title={`${service.name}: ${HEALTH_BUCKET_LABELS[bucket]}`}
            className={cn(
              "rounded-[2px]",
              size === "sm" ? "h-3.5 w-1.5" : "h-8 w-2.5",
              HEALTH_DOT_CLASSES[bucket],
              bucket === "deploying" && "motion-safe:animate-pulse",
            )}
          />
        );
      })}
    </div>
  );
}

/** A dot, count and label per state. Zero counts stay visible but dimmed, so the legend never shifts around. */
export function HealthLegend({ counts }: { counts: Record<HealthBucket, number> }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {HEALTH_BUCKET_ORDER.map((bucket) => (
        <li key={bucket} className={cn("flex items-center gap-2", counts[bucket] === 0 && "opacity-45")}>
          <span className={cn("size-2 rounded-[2px]", HEALTH_DOT_CLASSES[bucket])} />
          <span className="font-medium tabular-nums">{counts[bucket]}</span>
          <span className="text-muted-foreground">{HEALTH_BUCKET_LABELS[bucket]}</span>
        </li>
      ))}
    </ul>
  );
}
