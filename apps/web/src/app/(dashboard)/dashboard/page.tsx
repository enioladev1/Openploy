import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { Database02Icon, Folder02Icon, Layers01Icon, SourceCodeIcon } from "@hugeicons/core-free-icons";
import { getAuth } from "@/server/get-auth";
import { getDashboardStats, getServiceOverview } from "@/server/services/dashboard-service";
import { HEALTH_DOT_CLASSES, HealthLegend, HealthStrip } from "@/components/health-strip";
import { ServiceIcon } from "@/components/service-icon";
import { LinkButton } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import {
  HEALTH_BUCKET_LABELS,
  type HealthBucket,
  countByHealth,
  describeHealth,
  formatAge,
  formatUptime,
  healthBucket,
  sortByAttention,
} from "@/lib/service-health";
import { cn } from "@/lib/utils";
import { CreateProjectDialog } from "../projects/create-project-dialog";

const SERVICE_LIST_LIMIT = 12;

/** What the right-hand column says for each state - how long it's been that way, where that's meaningful. */
function stateAge(bucket: HealthBucket, changedAt: Date, now: number): string {
  const elapsed = now - changedAt.getTime();
  switch (bucket) {
    case "running":
      return `Up ${formatUptime(elapsed)}`;
    case "failed":
    case "stopped":
      return `${formatAge(elapsed)} ago`;
    case "deploying":
      return "In progress";
    case "idle":
      return "";
  }
}

interface InventoryRowProps {
  label: string;
  value: number;
  icon: IconSvgElement;
}

function InventoryRow({ label, value, icon }: InventoryRowProps) {
  return (
    <li>
      <Link
        href="/projects"
        className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <HugeiconsIcon icon={icon} size={16} strokeWidth={2} className="text-muted-foreground" />
        <span className="flex-1 text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">{value}</span>
      </Link>
    </li>
  );
}

export default async function DashboardPage() {
  const auth = await getAuth();
  if (!auth) return null;

  const [stats, overview] = await Promise.all([
    getDashboardStats(auth.organizationId),
    getServiceOverview(auth.organizationId),
  ]);

  const counts = countByHealth(overview);
  const services = sortByAttention(overview);
  const now = Date.now();

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-xl font-heading font-semibold">Dashboard</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {stats.projectCount === 0 ? "Nothing deployed yet" : describeHealth(counts)}
        </p>
      </header>

      {stats.projectCount === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Folder02Icon} size={20} strokeWidth={2} />
            </EmptyMedia>
            <EmptyTitle>Create your first project</EmptyTitle>
            <EmptyDescription>
              A project groups related services: an app, its database, and anything else it needs.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <CreateProjectDialog />
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Service health</CardTitle>
              <CardDescription>One light per service. Hover a light to see which one.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="rounded-xl bg-muted/60 p-3 ring-1 ring-foreground/5 ring-inset">
                {overview.length > 0 ? (
                  <HealthStrip services={overview} />
                ) : (
                  <div className="flex items-center gap-4">
                    <div aria-hidden className="flex gap-1 opacity-50">
                      {Array.from({ length: 8 }).map((_, i) => (
                        <span key={i} className={cn("h-8 w-2.5 rounded-[2px]", HEALTH_DOT_CLASSES.idle)} />
                      ))}
                    </div>
                    <p className="text-sm text-muted-foreground">Lights up as you add services to a project.</p>
                  </div>
                )}
              </div>
              <HealthLegend counts={counts} />
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start">
            <Card>
              <CardHeader>
                <CardTitle>Services</CardTitle>
                {services.length > 0 && <CardDescription>Failed and deploying services first.</CardDescription>}
              </CardHeader>
              {services.length === 0 ? (
                <CardContent className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">Add an app, database or compose stack to a project.</p>
                  <LinkButton href="/projects" variant="outline" size="sm">
                    Open projects
                  </LinkButton>
                </CardContent>
              ) : (
                <CardContent className="px-0">
                  <ul className="divide-y divide-border border-y border-border">
                    {services.slice(0, SERVICE_LIST_LIMIT).map((service) => {
                      const bucket = healthBucket(service);
                      return (
                        <li key={service.id}>
                          <Link
                            href={`/services/${service.id}`}
                            className="flex items-center gap-3 px-(--card-spacing) py-3 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                          >
                            <ServiceIcon type={service.type} engine={service.engine} templateId={service.templateId} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium">{service.name}</p>
                              <p className="truncate text-xs text-muted-foreground">{service.projectName}</p>
                            </div>
                            <span className="flex shrink-0 items-center gap-2 text-xs">
                              <span
                                className={cn(
                                  "size-2 rounded-[2px]",
                                  HEALTH_DOT_CLASSES[bucket],
                                  bucket === "deploying" && "motion-safe:animate-pulse",
                                )}
                              />
                              {HEALTH_BUCKET_LABELS[bucket]}
                            </span>
                            <span className="hidden w-20 shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:block">
                              {stateAge(bucket, service.runtimeStatusChangedAt, now)}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                  {services.length > SERVICE_LIST_LIMIT && (
                    <p className="px-(--card-spacing) pt-4 text-xs text-muted-foreground">
                      Showing {SERVICE_LIST_LIMIT} of {services.length}.{" "}
                      <Link href="/projects" className="font-medium text-foreground underline-offset-4 hover:underline">
                        See every service by project
                      </Link>
                    </p>
                  )}
                </CardContent>
              )}
            </Card>

            <Card size="sm">
              <CardHeader>
                <CardTitle>Inventory</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col">
                  <InventoryRow label="Projects" value={stats.projectCount} icon={Folder02Icon} />
                  <InventoryRow label="Applications" value={stats.applicationCount} icon={SourceCodeIcon} />
                  <InventoryRow label="Databases" value={stats.databaseCount} icon={Database02Icon} />
                  <InventoryRow label="Compose stacks" value={stats.composeCount} icon={Layers01Icon} />
                </ul>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
