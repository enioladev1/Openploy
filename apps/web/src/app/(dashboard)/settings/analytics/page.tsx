import { SettingsPageHeader } from "@/components/settings-page-header";
import { getAuth } from "@/server/get-auth";
import { AnalyticsSettingsCard } from "./analytics-settings-card";

export default async function AnalyticsSettingsPage() {
  const auth = await getAuth();
  if (!auth) return null;

  return (
    <div className="max-w-3xl">
      <SettingsPageHeader title="Web analytics" description="See who visits your apps, and from which countries." />
      {auth.role === "owner" ? (
        <AnalyticsSettingsCard />
      ) : (
        <p className="text-sm text-muted-foreground">Ask an owner to turn web analytics on or off.</p>
      )}
    </div>
  );
}
