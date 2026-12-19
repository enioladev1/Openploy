"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ANALYTICS_MAX_RETENTION_DAYS, ANALYTICS_MIN_RETENTION_DAYS } from "@openploy/shared";
import { trpc } from "@/app/providers";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";

interface Settings {
  enabled: boolean;
  retentionDays: number;
  lastRunAt: string | null;
  lastError: string | null;
}

function SettingsForm({ settings }: { settings: Settings }) {
  const utils = trpc.useUtils();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [days, setDays] = useState(String(settings.retentionDays));

  const retentionDays = /^\d+$/.test(days.trim()) ? Number(days) : null;
  const daysValid = retentionDays !== null && retentionDays >= ANALYTICS_MIN_RETENTION_DAYS && retentionDays <= ANALYTICS_MAX_RETENTION_DAYS;
  const isDirty = enabled !== settings.enabled || retentionDays !== settings.retentionDays;
  const restartsProxy = enabled !== settings.enabled;

  const save = trpc.analytics.setSettings.useMutation({
    onSuccess: () => {
      toast.success(enabled ? "Web analytics is turning on" : "Web analytics is turning off");
      void utils.analytics.getSettings.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Web analytics</CardTitle>
        <CardDescription>
          Counts visits to every app and compose service that has a domain, with a country map, top pages and more. It reads the
          proxy&apos;s request log, so nothing is added to your apps.
        </CardDescription>
      </CardHeader>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!daysValid || retentionDays === null) return;
          save.mutate({ enabled, retentionDays });
        }}
        className="contents"
      >
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal" className="items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <FieldLabel htmlFor="analyticsEnabled">Collect web analytics</FieldLabel>
                <FieldDescription>Counting starts when you turn this on. Earlier visits are not included.</FieldDescription>
              </div>
              <Switch id="analyticsEnabled" isSelected={enabled} onChange={setEnabled} aria-label="Collect web analytics" />
            </Field>

            <Field data-invalid={!daysValid || undefined}>
              <FieldLabel htmlFor="analyticsRetention">Keep data for (days)</FieldLabel>
              <Input
                id="analyticsRetention"
                type="number"
                inputMode="numeric"
                min={ANALYTICS_MIN_RETENTION_DAYS}
                max={ANALYTICS_MAX_RETENTION_DAYS}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                required
              />
              <FieldDescription>
                {ANALYTICS_MIN_RETENTION_DAYS} to {ANALYTICS_MAX_RETENTION_DAYS}. Older counts are deleted automatically.
              </FieldDescription>
            </Field>

            {restartsProxy && (
              <Alert>
                <AlertDescription>
                  {enabled ? "Turning this on" : "Turning this off"} restarts the proxy that serves your apps. Sites are unreachable for a few
                  seconds while it comes back.
                </AlertDescription>
              </Alert>
            )}

            {settings.lastError && (
              <Alert variant="destructive">
                <AlertDescription>The last attempt to read the request log failed: {settings.lastError}</AlertDescription>
              </Alert>
            )}

            <div className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
              <p className="mb-1 font-medium text-foreground">What is kept</p>
              <p>
                Counts per hour, and one anonymous mark per visitor per day. Visitor IP addresses are never saved: the country is looked
                up on this server and the address is discarded. Analytics never keeps query strings, cookies or logins. The proxy&apos;s own
                request log (capped at 30 MB, so only the most recent traffic) does hold full URLs until it rolls over. Visitors from bots are
                counted separately and hidden by default.
              </p>
              <p className="mt-2">
                Country data is from{" "}
                <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                  IP Geolocation by DB-IP
                </a>
                .
              </p>
            </div>
          </FieldGroup>
        </CardContent>

        <CardFooter>
          <Button type="submit" isDisabled={!isDirty || !daysValid || save.isPending}>
            {save.isPending && <Spinner className="size-4" />}
            {save.isPending ? "Saving..." : "Save changes"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

export function AnalyticsSettingsCard() {
  const settings = trpc.analytics.getSettings.useQuery();

  if (!settings.data) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-40" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-16 w-full" />
        </CardContent>
      </Card>
    );
  }

  return <SettingsForm settings={settings.data} />;
}
