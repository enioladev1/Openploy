import { SettingsPageHeader } from "@/components/settings-page-header";
import { getAuth } from "@/server/get-auth";
import { MonitoringPanel } from "./monitoring-panel";

export default async function MonitoringPage() {
  const auth = await getAuth();
  if (!auth) return null;

  return (
    <div className="max-w-6xl">
      <SettingsPageHeader title="Monitoring" description="How busy this server is right now." />
      {auth.role === "owner" ? (
        <MonitoringPanel />
      ) : (
        <p className="text-sm text-muted-foreground">Ask an owner to view server monitoring.</p>
      )}
    </div>
  );
}
