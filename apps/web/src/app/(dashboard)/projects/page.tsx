import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, Folder02Icon } from "@hugeicons/core-free-icons";
import { getAuth } from "@/server/get-auth";
import { groupServiceIcons } from "@/lib/group-service-icons";
import { countByHealth, describeHealth, formatAge } from "@/lib/service-health";
import { listProjects } from "@/server/services/project-service";
import { HealthStrip } from "@/components/health-strip";
import { ServiceIcon } from "@/components/service-icon";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { CreateProjectDialog } from "./create-project-dialog";

/** Past this many distinct service kinds, the card shows "+N" instead of more icons. */
const MAX_ICON_GROUPS = 6;

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export default async function ProjectsPage() {
  const auth = await getAuth();
  if (!auth) return null; // layout already redirects; this satisfies the type checker

  const projects = await listProjects(auth.organizationId);
  const serviceTotal = projects.reduce((sum, project) => sum + project.serviceCount, 0);
  const now = Date.now();

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-heading font-semibold">Projects</h1>
          {projects.length > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              {plural(projects.length, "project")} · {plural(serviceTotal, "service")}
            </p>
          )}
        </div>
        {projects.length > 0 && <CreateProjectDialog />}
      </header>

      {projects.length === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Folder02Icon} size={20} strokeWidth={2} />
            </EmptyMedia>
            <EmptyTitle>No projects yet</EmptyTitle>
            <EmptyDescription>
              A project groups related services: an app, its database, and anything else it needs.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <CreateProjectDialog />
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => {
            const groups = groupServiceIcons(project.services);
            const shownGroups = groups.slice(0, MAX_ICON_GROUPS);
            const hiddenGroupCount = groups.length - shownGroups.length;

            return (
              <Link
                key={project.id}
                href={`/projects/${project.id}`}
                className="group/project rounded-4xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <Card className="h-full transition-shadow group-hover/project:shadow-lg group-hover/project:ring-foreground/15">
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between gap-3">
                      <span className="truncate">{project.name}</span>
                      <HugeiconsIcon
                        icon={ArrowUpRight01Icon}
                        size={16}
                        strokeWidth={2}
                        className="shrink-0 text-muted-foreground transition-[color,translate] group-hover/project:translate-x-0.5 group-hover/project:-translate-y-0.5 group-hover/project:text-foreground"
                      />
                    </CardTitle>
                    <CardDescription className="line-clamp-1">
                      {project.description || `Created ${formatAge(now - project.createdAt.getTime())} ago`}
                    </CardDescription>
                  </CardHeader>

                  <CardContent className="mt-auto flex flex-col gap-4">
                    {groups.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {shownGroups.map((group) => (
                          <span key={group.templateId ?? group.engine ?? group.type} className="relative">
                            <ServiceIcon
                              type={group.type}
                              engine={group.engine}
                              templateId={group.templateId}
                              size={36}
                              label={`${group.templateId ?? group.engine ?? group.type}${group.count > 1 ? ` ×${group.count}` : ""}`}
                            />
                            {group.count > 1 && (
                              <span className="absolute -right-1.5 -bottom-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-medium text-background ring-2 ring-card">
                                {group.count}
                              </span>
                            )}
                          </span>
                        ))}
                        {hiddenGroupCount > 0 && (
                          <span className="text-xs font-medium text-muted-foreground">+{hiddenGroupCount}</span>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-3 border-t border-border pt-4">
                      {project.services.length > 0 && (
                        <HealthStrip size="sm" services={project.services} />
                      )}
                      <span className="truncate text-xs text-muted-foreground">
                        {describeHealth(countByHealth(project.services))}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
