import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  AlertCircleIcon,
  ArrowUpRight01Icon,
  Building03Icon,
  CheckmarkCircle02Icon,
  GithubIcon,
  UserIcon,
} from "@hugeicons/core-free-icons";
import { SettingsPageHeader } from "@/components/settings-page-header";
import { StatusBadge } from "@/components/status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { getAuth } from "@/server/get-auth";
import { getGithubApp, listInstallations } from "@/server/services/github-service";

interface PageProps {
  searchParams: Promise<{ error?: string; setup?: string; installed?: string }>;
}

// GitHub's own "which repos can this installation see" UI - organization
// installations live under the org's settings, personal ones under the user's.
function getManageInstallationUrl(installation: { installationId: string; accountLogin: string; accountType: string }): string {
  return installation.accountType === "Organization"
    ? `https://github.com/organizations/${installation.accountLogin}/settings/installations/${installation.installationId}`
    : `https://github.com/settings/installations/${installation.installationId}`;
}

const SETUP_STEPS = [
  { title: "Create the GitHub App", body: "One click. GitHub asks you to confirm, and the app is owned by your account." },
  { title: "Connect your accounts", body: "Install it on your personal account or on an organization." },
  { title: "Choose repositories", body: "On GitHub, pick which repositories Openploy can read." },
];

export default async function GithubSettingsPage({ searchParams }: PageProps) {
  const auth = await getAuth();
  if (!auth) return null;

  const params = await searchParams;
  const app = await getGithubApp();
  const installations = app ? await listInstallations(auth.organizationId) : [];

  return (
    <div className="max-w-3xl">
      <SettingsPageHeader title="GitHub" description="Let Openploy read your repositories so it can build and deploy them." />

      {params.error && (
        <Alert variant="destructive" className="mb-4">
          <HugeiconsIcon icon={AlertCircleIcon} size={16} strokeWidth={2} />
          <AlertDescription>Something went wrong: {params.error}</AlertDescription>
        </Alert>
      )}
      {params.setup === "success" && (
        <Alert className="mb-4">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={16} strokeWidth={2} />
          <AlertDescription>GitHub App created. Connect an account to start using it.</AlertDescription>
        </Alert>
      )}
      {params.installed === "success" && (
        <Alert className="mb-4">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={16} strokeWidth={2} />
          <AlertDescription>Account connected.</AlertDescription>
        </Alert>
      )}

      {!app ? (
        <Card>
          <CardContent>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HugeiconsIcon icon={GithubIcon} size={20} strokeWidth={2} />
                </EmptyMedia>
                <EmptyTitle>Connect GitHub</EmptyTitle>
                <EmptyDescription>
                  {auth.role === "owner"
                    ? "Register a GitHub App for this installation to deploy from your repositories."
                    : "Ask an owner to set up the GitHub App for this installation."}
                </EmptyDescription>
              </EmptyHeader>
              {auth.role === "owner" && (
                <EmptyContent>
                  <LinkButton href="/api/github/manifest-start">
                    <HugeiconsIcon icon={GithubIcon} size={16} strokeWidth={2} />
                    Set up GitHub App
                  </LinkButton>
                </EmptyContent>
              )}
            </Empty>

            <ol className="mt-2 grid gap-3 border-t pt-6 sm:grid-cols-3">
              {SETUP_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-3 sm:flex-col sm:gap-2">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-sm font-medium">{step.title}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>GitHub App</CardTitle>
              <CardDescription>The app Openploy uses to talk to GitHub.</CardDescription>
            </CardHeader>
            <CardContent>
              <Item variant="outline">
                <ItemMedia variant="icon">
                  <HugeiconsIcon icon={GithubIcon} size={20} strokeWidth={2} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle className="[overflow-wrap:anywhere]">
                    {app.appSlug}
                    <StatusBadge status="active" />
                  </ItemTitle>
                  <ItemDescription>Registered for this instance</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <LinkButton
                    variant="outline"
                    size="sm"
                    href={`https://github.com/apps/${app.appSlug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    View on GitHub
                    <HugeiconsIcon icon={ArrowUpRight01Icon} size={14} strokeWidth={2} />
                  </LinkButton>
                </ItemActions>
              </Item>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Connected accounts</CardTitle>
              <CardDescription>Accounts and organizations whose repositories Openploy can read.</CardDescription>
              <CardAction>
                <LinkButton variant="outline" size="sm" href="/api/github/install-start">
                  <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2} />
                  Connect account
                </LinkButton>
              </CardAction>
            </CardHeader>
            <CardContent>
              {installations.length === 0 ? (
                <Empty className="rounded-2xl border border-dashed">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <HugeiconsIcon icon={UserIcon} size={20} strokeWidth={2} />
                    </EmptyMedia>
                    <EmptyTitle>No accounts connected yet</EmptyTitle>
                    <EmptyDescription>Connect an account to choose which repositories Openploy can deploy.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ItemGroup>
                  {installations.map((installation) => (
                    <Item key={installation.id} variant="outline" size="sm">
                      <ItemMedia variant="icon">
                        <HugeiconsIcon
                          icon={installation.accountType === "Organization" ? Building03Icon : UserIcon}
                          size={16}
                          strokeWidth={2}
                        />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle className="[overflow-wrap:anywhere]">
                          {installation.accountLogin}
                          <Badge variant="outline">{installation.accountType}</Badge>
                        </ItemTitle>
                        <ItemDescription>Choose which repositories Openploy can see</ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        <LinkButton
                          variant="outline"
                          size="sm"
                          href={getManageInstallationUrl(installation)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Manage repos
                          <HugeiconsIcon icon={ArrowUpRight01Icon} size={14} strokeWidth={2} />
                        </LinkButton>
                      </ItemActions>
                    </Item>
                  ))}
                </ItemGroup>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
