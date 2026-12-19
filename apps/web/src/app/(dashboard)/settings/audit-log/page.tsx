import { SettingsPageHeader } from "@/components/settings-page-header";
import { getAuth } from "@/server/get-auth";
import { AuditLogPanel } from "./audit-log-panel";

export default async function AuditLogPage() {
  const auth = await getAuth();
  if (!auth) return null;

  return (
    <div className="max-w-5xl">
      <SettingsPageHeader title="Audit log" description="Every sensitive action taken on this installation, newest first." />
      {auth.role === "owner" ? (
        <AuditLogPanel />
      ) : (
        <p className="text-sm text-muted-foreground">Ask an owner to view the audit log.</p>
      )}
    </div>
  );
}
