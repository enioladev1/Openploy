import { SettingsPageHeader } from "@/components/settings-page-header";
import { getPlatformPublicIp } from "@/server/base-url";
import { getAuth } from "@/server/get-auth";
import { DashboardDomainPanel } from "./dashboard-domain-panel";

export default async function DashboardDomainPage() {
  const auth = await getAuth();
  if (!auth) return null;

  // Optional hint only - PLATFORM_PUBLIC_IP isn't guaranteed to be set on
  // every install, and the page must still render fine without it.
  let publicIp: string | null = null;
  try {
    publicIp = getPlatformPublicIp();
  } catch {
    publicIp = null;
  }

  return (
    <div className="max-w-3xl">
      <SettingsPageHeader title="Dashboard domain" description="The address you open this dashboard at." />
      {auth.role === "owner" ? (
        <DashboardDomainPanel publicIp={publicIp} />
      ) : (
        <p className="text-sm text-muted-foreground">Ask an owner to change the dashboard domain.</p>
      )}
    </div>
  );
}
