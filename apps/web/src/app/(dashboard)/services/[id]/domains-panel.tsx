"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowUpRight01Icon, Delete02Icon, GlobeIcon, LockIcon, ReloadIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { trpc } from "@/app/providers";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type Mode = "custom" | "nip";

const SOURCE_OPTIONS: Array<{ value: Mode; title: string; description: string }> = [
  { value: "custom", title: "Your own domain", description: "Like app.example.com. Point its DNS at this server first." },
  { value: "nip", title: "Instant nip.io domain", description: "Works right away with no DNS setup. Good for testing." },
];

const HINTS: Record<string, string> = {
  pending: "Waiting for Let's Encrypt to issue the certificate. This needs the domain's DNS to point at this server.",
  failed: "Let's Encrypt couldn't issue the certificate. Check the domain's DNS, then recheck.",
};

interface DomainRowData {
  id: string;
  host: string;
  path: string;
  targetPort: number | null;
  isPrimary: boolean;
  certificateStatus: string | null;
}

function DomainRow({
  domain,
  isRechecking,
  isDeleting,
  onRecheck,
  onDelete,
}: {
  domain: DomainRowData;
  isRechecking: boolean;
  isDeleting: boolean;
  onRecheck: () => void;
  onDelete: () => void;
}) {
  const issued = domain.certificateStatus === "issued";
  const url = `${issued ? "https://" : "http://"}${domain.host}${domain.path !== "/" ? domain.path : ""}`;
  const needsAttention = domain.certificateStatus === "pending" || domain.certificateStatus === "failed";
  const hint = domain.certificateStatus ? HINTS[domain.certificateStatus] : undefined;

  return (
    <li className="flex flex-col gap-3 rounded-2xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium underline-offset-4 [overflow-wrap:anywhere] hover:underline"
          >
            {domain.host}
            {domain.path !== "/" && <span className="font-normal text-muted-foreground">{domain.path}</span>}
            <HugeiconsIcon icon={ArrowUpRight01Icon} size={14} strokeWidth={2} className="shrink-0 text-muted-foreground" />
          </a>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {domain.isPrimary && <Badge variant="secondary">Primary</Badge>}
            {domain.targetPort !== null && (
              <Badge variant="outline" className="font-mono">
                port {domain.targetPort}
              </Badge>
            )}
            {domain.certificateStatus ? (
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <HugeiconsIcon icon={LockIcon} size={12} strokeWidth={2} />
                HTTPS
                <StatusBadge status={domain.certificateStatus} />
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">HTTP only</span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {needsAttention && (
            <Button type="button" variant="outline" size="sm" isDisabled={isRechecking} onPress={onRecheck}>
              {isRechecking ? <Spinner className="size-4" /> : <HugeiconsIcon icon={ReloadIcon} size={14} strokeWidth={2} />}
              Recheck TLS
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" isDisabled={isDeleting} onPress={onDelete}>
            {isDeleting ? <Spinner className="size-4" /> : <HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={2} />}
            Delete
          </Button>
        </div>
      </div>

      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </li>
  );
}

export function DomainsPanel({ serviceId }: { serviceId: string }) {
  const utils = trpc.useUtils();
  const domains = trpc.domains.list.useQuery({ serviceId });
  const createDomain = trpc.domains.create.useMutation({
    onSuccess: () => {
      toast.success("Domain added");
      setHost("");
      void utils.domains.list.invalidate({ serviceId });
    },
    onError: (err) => toast.error(err.message),
  });
  const generateNipIo = trpc.domains.generateNipIo.useMutation({
    onSuccess: () => {
      toast.success("nip.io domain generated");
      void utils.domains.list.invalidate({ serviceId });
    },
    onError: (err) => toast.error(err.message),
  });
  const deleteDomain = trpc.domains.delete.useMutation({
    onSuccess: () => {
      toast.success("Domain deleted");
      void utils.domains.list.invalidate({ serviceId });
    },
    onError: (err) => toast.error(err.message),
  });
  const recheckCertificate = trpc.domains.recheckCertificate.useMutation({
    onSuccess: () => {
      toast.success("Certificate status rechecked");
      void utils.domains.list.invalidate({ serviceId });
    },
    onError: (err) => toast.error(err.message),
  });

  const [mode, setMode] = useState<Mode>("custom");
  const [host, setHost] = useState("");
  const [targetPort, setTargetPort] = useState("3000");
  const [enableTls, setEnableTls] = useState(true);

  const isSubmitting = mode === "custom" ? createDomain.isPending : generateNipIo.isPending;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Card>
        <CardHeader>
          <CardTitle>Domains</CardTitle>
          <CardDescription>Addresses that reach this service from the internet.</CardDescription>
        </CardHeader>
        <CardContent>
          {!domains.data ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : domains.data.length === 0 ? (
            <Empty className="rounded-2xl border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HugeiconsIcon icon={GlobeIcon} size={20} strokeWidth={2} />
                </EmptyMedia>
                <EmptyTitle>No domains yet</EmptyTitle>
                <EmptyDescription>Add one on the right to open this service in a browser.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-3">
              {domains.data.map((domain) => (
                <DomainRow
                  key={domain.id}
                  domain={domain}
                  isRechecking={recheckCertificate.isPending && recheckCertificate.variables?.domainId === domain.id}
                  isDeleting={deleteDomain.isPending && deleteDomain.variables?.domainId === domain.id}
                  onRecheck={() => recheckCertificate.mutate({ serviceId, domainId: domain.id })}
                  onDelete={() => deleteDomain.mutate({ serviceId, domainId: domain.id })}
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add a domain</CardTitle>
          <CardDescription>Choose where the address comes from.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (mode === "custom") {
                createDomain.mutate({ serviceId, host, targetPort: Number(targetPort), enableTls, isPrimary: false });
              } else {
                generateNipIo.mutate({ serviceId, targetPort: Number(targetPort), enableTls });
              }
            }}
          >
            <FieldGroup>
              <RadioGroup aria-label="Domain source" value={mode} onChange={(value) => setMode(value as Mode)} className="gap-2">
                {SOURCE_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors hover:bg-muted/40",
                      mode === option.value && "border-foreground/40 bg-muted/50",
                    )}
                  >
                    <RadioGroupItem value={option.value} className="mt-0.5" />
                    <span>
                      <span className="block text-sm font-medium">{option.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{option.description}</span>
                    </span>
                  </label>
                ))}
              </RadioGroup>

              {mode === "custom" && (
                <Field>
                  <FieldLabel htmlFor="host">Domain</FieldLabel>
                  <Input id="host" value={host} onChange={(e) => setHost(e.target.value)} placeholder="app.example.com" required />
                </Field>
              )}

              <Field>
                <FieldLabel htmlFor="targetPort">Port</FieldLabel>
                <Input
                  id="targetPort"
                  type="number"
                  min={1}
                  max={65535}
                  value={targetPort}
                  onChange={(e) => setTargetPort(e.target.value)}
                  className="sm:max-w-40"
                  required
                />
                <FieldDescription>The port your app listens on inside its container.</FieldDescription>
              </Field>

              <Field orientation="horizontal">
                <Switch id="enableTls" isSelected={enableTls} onChange={setEnableTls} />
                <FieldContent>
                  <FieldLabel htmlFor="enableTls">HTTPS (Let&apos;s Encrypt)</FieldLabel>
                  <FieldDescription>Get a free certificate. Turn off to serve over plain HTTP.</FieldDescription>
                </FieldContent>
              </Field>

              <Button type="submit" isDisabled={isSubmitting} className="self-start">
                {isSubmitting && <Spinner className="size-4" />}
                {mode === "custom" ? (isSubmitting ? "Adding..." : "Add domain") : isSubmitting ? "Generating..." : "Generate nip.io domain"}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
