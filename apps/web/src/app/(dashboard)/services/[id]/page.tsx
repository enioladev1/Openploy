import { Suspense } from "react";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { environments, getOrgScopedService } from "@openploy/db";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { getAuth } from "@/server/get-auth";
import { getProject } from "@/server/services/project-service";
import { db } from "@/server/db";
import { LinkButton } from "@/components/ui/button";
import { ApplicationServiceView } from "./application-view";
import { DatabaseServiceView } from "./database-view";
import { ComposeServiceView } from "./compose-view";
import { DeleteServiceButton } from "./delete-service-button";
import { RenameServiceButton } from "./rename-service-button";
import { ServiceLifecycleControls } from "./service-lifecycle-controls";

export default async function ServiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuth();
  if (!auth) return null;

  const { id } = await params;
  const service = await getOrgScopedService(db, auth.organizationId, id);
  if (!service) notFound();

  const project = await getProject(auth.organizationId, service.projectId).catch(() => null);
  const environment = await db.query.environments.findFirst({ where: eq(environments.id, service.environmentId) });
  const projectHref = `/projects/${service.projectId}${environment && !environment.isDefault ? `?env=${environment.id}` : ""}`;

  return (
    <div>
      <LinkButton variant="link" href={projectHref} className="mb-2 h-auto p-0">
        <HugeiconsIcon icon={ArrowLeft02Icon} size={14} strokeWidth={2} />
        {project?.name ?? "Project"}
        {environment && <span className="font-normal text-muted-foreground">/ {environment.name}</span>}
      </LinkButton>

      <div className="mb-6 flex items-start justify-between">
        <div>
          <RenameServiceButton serviceId={service.id} serviceName={service.name} />
          <ServiceLifecycleControls
            serviceId={service.id}
            initialRuntimeStatus={service.runtimeStatus}
            serviceType={service.type}
          />
        </div>
        <DeleteServiceButton
          serviceId={service.id}
          serviceName={service.name}
          serviceType={service.type}
          projectId={service.projectId}
          environmentId={service.environmentId}
        />
      </div>

      <Suspense fallback={null}>
        {service.type === "application" && <ApplicationServiceView serviceId={service.id} />}
        {service.type === "database" && <DatabaseServiceView serviceId={service.id} />}
        {service.type === "compose" && <ComposeServiceView serviceId={service.id} />}
      </Suspense>
    </div>
  );
}
