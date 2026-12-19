"use client";

import { useEffect, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, Delete02Icon, GlobeIcon, ReloadIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { trpc } from "@/app/providers";
import { CopyButton } from "@/components/copy-button";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";

const CERTIFICATE_HINTS: Record<string, string> = {
  pending: "Waiting for Let's Encrypt to issue a certificate. This needs the DNS record below to point at this server.",
  failed: "Let's Encrypt could not issue a certificate. Check the DNS record, then recheck.",
};

function DnsRecord({ host, publicIp }: { host: string; publicIp: string }) {
  return (
    <div className="rounded-2xl border bg-muted/30 p-4">
      <p className="text-sm font-medium">Add this DNS record first</p>
      <p className="mt-0.5 text-sm text-muted-foreground">Do this at your domain provider, so the certificate check can succeed.</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Type</dt>
        <dd className="font-mono">A</dd>
        <dt className="text-muted-foreground">Name</dt>
        <dd className="font-mono [overflow-wrap:anywhere]">{host || "your domain"}</dd>
        <dt className="text-muted-foreground">Value</dt>
        <dd className="flex items-center gap-2">
          <span className="font-mono">{publicIp}</span>
          <CopyButton value={publicIp} label="Copy IP address" />
        </dd>
      </dl>
    </div>
  );
}

export function DashboardDomainPanel({ publicIp }: { publicIp: string | null }) {
  const utils = trpc.useUtils();
  const domain = trpc.platformDomain.get.useQuery(undefined, { refetchInterval: 5000 });
  const acmeEmail = trpc.platformDomain.getAcmeEmail.useQuery();

  const [host, setHost] = useState("");
  const [enableTls, setEnableTls] = useState(true);
  const [removeDialogOpen, setRemoveDialogOpen] = useState(false);
  const [email, setEmail] = useState("");

  const setDomain = trpc.platformDomain.set.useMutation({
    onSuccess: () => {
      toast.success("Dashboard domain saved");
      setHost("");
      void utils.platformDomain.get.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const recheck = trpc.platformDomain.recheckCertificate.useMutation({
    onSuccess: () => {
      toast.success("Certificate status rechecked");
      void utils.platformDomain.get.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const remove = trpc.platformDomain.remove.useMutation({
    onSuccess: () => {
      toast.success("Dashboard domain removed");
      setRemoveDialogOpen(false);
      void utils.platformDomain.get.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  // Prefill once the current value loads - a plain useState default can't see
  // it yet since the query hasn't resolved on first render.
  useEffect(() => {
    if (acmeEmail.data?.email) setEmail(acmeEmail.data.email);
  }, [acmeEmail.data?.email]);

  const updateAcmeEmail = trpc.platformDomain.updateAcmeEmail.useMutation({
    onSuccess: () => {
      toast.success("Let's Encrypt email updated");
      void utils.platformDomain.getAcmeEmail.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const current = domain.data;
  const certificateHint = current?.certificateStatus ? CERTIFICATE_HINTS[current.certificateStatus] : undefined;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Current domain</CardTitle>
          <CardDescription>Where the dashboard is reachable right now.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {domain.isLoading ? (
            <Skeleton className="h-16 w-full rounded-2xl" />
          ) : current ? (
            <>
              <Item variant="outline">
                <ItemMedia variant="icon">
                  <HugeiconsIcon icon={GlobeIcon} size={18} strokeWidth={2} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle className="[overflow-wrap:anywhere]">
                    <a
                      href={`${current.certificateId ? "https" : "http"}://${current.host}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                    >
                      {current.host}
                      <HugeiconsIcon icon={ArrowUpRight01Icon} size={14} strokeWidth={2} className="shrink-0 text-muted-foreground" />
                    </a>
                    {current.certificateStatus && <StatusBadge status={current.certificateStatus} />}
                  </ItemTitle>
                  <ItemDescription>{current.certificateId ? "HTTPS via Let's Encrypt" : "HTTP only - no certificate requested"}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  {(current.certificateStatus === "pending" || current.certificateStatus === "failed") && (
                    <Button variant="outline" size="sm" isDisabled={recheck.isPending} onPress={() => recheck.mutate()}>
                      {recheck.isPending ? <Spinner className="size-4" /> : <HugeiconsIcon icon={ReloadIcon} size={14} strokeWidth={2} />}
                      Recheck TLS
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onPress={() => setRemoveDialogOpen(true)}>
                    <HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={2} />
                    Remove
                  </Button>
                </ItemActions>
              </Item>
              {certificateHint && <p className="px-1 text-sm text-muted-foreground">{certificateHint}</p>}
            </>
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-dashed p-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <HugeiconsIcon icon={GlobeIcon} size={16} strokeWidth={2} />
              </span>
              <div>
                <p className="text-sm font-medium">No domain set</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  The dashboard is only reachable directly, not through a custom domain. Set one below.
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{current ? "Change domain" : "Set a domain"}</CardTitle>
          <CardDescription>
            {current ? "Replaces the current domain." : "Serve the dashboard from your own domain, with HTTPS."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setDomain.mutate({ host, enableTls });
            }}
          >
            <FieldGroup>
              {publicIp ? (
                <DnsRecord host={host.trim()} publicIp={publicIp} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Point an A record for this domain at your server before saving, so the certificate check can succeed.
                </p>
              )}

              <Field>
                <FieldLabel htmlFor="host">Domain</FieldLabel>
                <Input id="host" value={host} onChange={(e) => setHost(e.target.value)} placeholder="dashboard.example.com" required />
              </Field>

              <Field orientation="horizontal">
                <Switch id="enableTls" isSelected={enableTls} onChange={setEnableTls} />
                <FieldContent>
                  <FieldLabel htmlFor="enableTls">HTTPS (Let&apos;s Encrypt)</FieldLabel>
                  <FieldDescription>Get a free certificate. Turn this off to serve over plain HTTP.</FieldDescription>
                </FieldContent>
              </Field>

              <Button type="submit" isDisabled={setDomain.isPending} className="self-start">
                {setDomain.isPending && <Spinner className="size-4" />}
                {setDomain.isPending ? "Saving..." : "Save domain"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Let&apos;s Encrypt notifications</CardTitle>
          <CardDescription>Where Let&apos;s Encrypt writes if a certificate renewal ever fails.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateAcmeEmail.mutate({ email });
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="acmeEmail">Email</FieldLabel>
                <Input
                  id="acmeEmail"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
                <FieldDescription>Set from the first admin&apos;s signup email. Change it here if needed.</FieldDescription>
              </Field>

              <Button type="submit" isDisabled={updateAcmeEmail.isPending} className="self-start">
                {updateAcmeEmail.isPending && <Spinner className="size-4" />}
                {updateAcmeEmail.isPending ? "Saving..." : "Update email"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>

      {removeDialogOpen && (
        <Dialog isOpen onOpenChange={setRemoveDialogOpen} className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove dashboard domain</DialogTitle>
            <DialogDescription>
              The dashboard will no longer be reachable at <strong>{current?.host}</strong>. Make sure you have another way to
              reach it before removing this.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" isDisabled={remove.isPending} onPress={() => setRemoveDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" isDisabled={remove.isPending} onPress={() => remove.mutate()}>
              {remove.isPending && <Spinner className="size-4" />}
              {remove.isPending ? "Removing..." : "Confirm remove"}
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
}
