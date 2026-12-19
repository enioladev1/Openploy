import { notFound } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { getAuth } from "@/server/get-auth";
import { listEnvironments } from "@/server/services/environment-service";
import { getProject } from "@/server/services/project-service";
import { LinkButton } from "@/components/ui/button";
import { CreateServiceDialog } from "./create-service-dialog";
import { DeleteProjectButton } from "./delete-project-button";
import { EnvironmentSwitcher } from "./environment-switcher";
import { ProjectServicesPanel } from "./project-services-panel";

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ env?: string }>;
}) {
  const auth = await getAuth();
  if (!auth) return null;

  const { id } = await params;
  const project = await getProject(auth.organizationId, id).catch(() => null);
  if (!project) notFound();

  // Only environments of this (org-checked) project are listed, so an ?env= from elsewhere just falls back to the default.
  const environments = await listEnvironments(project.id);
  const { env } = await searchParams;
  const selected = environments.find((e) => e.id === env) ?? environments.find((e) => e.isDefault) ?? environments[0];
  if (!selected) notFound();

  return (
    <div>
      <LinkButton variant="link" href="/projects" className="mb-2 h-auto p-0">
        <HugeiconsIcon icon={ArrowLeft02Icon} size={14} strokeWidth={2} />
        Projects
      </LinkButton>

      <div className="mb-6 flex items-start justify-between">
        <div className="flex flex-col gap-3">
          <h1 className="text-xl font-heading font-semibold">{project.name}</h1>
          <EnvironmentSwitcher
            projectId={project.id}
            environments={environments.map((e) => ({ id: e.id, name: e.name, isDefault: e.isDefault, serviceCount: e.serviceCount }))}
            selectedId={selected.id}
          />
        </div>
        <div className="flex gap-2">
          <CreateServiceDialog projectId={project.id} environmentId={selected.id} />
          <DeleteProjectButton projectId={project.id} projectName={project.name} />
        </div>
      </div>

      <ProjectServicesPanel key={selected.id} projectId={project.id} environmentId={selected.id} />
    </div>
  );
}
