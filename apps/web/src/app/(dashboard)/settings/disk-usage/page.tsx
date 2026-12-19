import { SettingsPageHeader } from "@/components/settings-page-header";
import { getAuth } from "@/server/get-auth";
import { DiskUsagePanel } from "./disk-usage-panel";

export default async function DiskUsagePage() {
  const auth = await getAuth();
  if (!auth) return null;

  return (
    <div className="max-w-6xl">
      <SettingsPageHeader title="Disk usage" description="What Docker is storing on this server, and how to reclaim space." />
      {auth.role === "owner" ? (
        <DiskUsagePanel />
      ) : (
        <p className="text-sm text-muted-foreground">Ask an owner to manage disk usage and cleanup.</p>
      )}
    </div>
  );
}
