"use client";

import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/app/providers";
import { ROLLBACK_MAX_KEEP_DAYS, ROLLBACK_MAX_KEEP_VERSIONS } from "@openploy/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";

interface Retention {
  keepVersions: number;
  keepDays: number;
}

function toInteger(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  return Number(value);
}

function RollbackRetentionForm({ retention }: { retention: Retention }) {
  const utils = trpc.useUtils();
  const [versions, setVersions] = useState(String(retention.keepVersions));
  const [days, setDays] = useState(String(retention.keepDays));

  const keepVersions = toInteger(versions);
  const keepDays = toInteger(days);
  const versionsValid = keepVersions !== null && keepVersions <= ROLLBACK_MAX_KEEP_VERSIONS;
  const daysValid = keepDays !== null && keepDays >= 1 && keepDays <= ROLLBACK_MAX_KEEP_DAYS;
  const isDirty = keepVersions !== retention.keepVersions || keepDays !== retention.keepDays;

  const save = trpc.diskUsage.setRollbackRetention.useMutation({
    onSuccess: () => {
      toast.success("Rollback settings saved");
      void utils.diskUsage.getRollbackRetention.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Rollback versions</CardTitle>
        <CardDescription>
          Each app can go back to its last few versions. Older versions are removed by the cleanup, so they stop taking up space.
        </CardDescription>
      </CardHeader>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (keepVersions === null || keepDays === null || !versionsValid || !daysValid) return;
          save.mutate({ keepVersions, keepDays });
        }}
        className="contents"
      >
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!versionsValid || undefined}>
                <FieldLabel htmlFor="rollbackKeepVersions">Versions to keep per app</FieldLabel>
                <Input
                  id="rollbackKeepVersions"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={ROLLBACK_MAX_KEEP_VERSIONS}
                  value={versions}
                  onChange={(e) => setVersions(e.target.value)}
                  required
                />
                <FieldDescription>
                  0 to {ROLLBACK_MAX_KEEP_VERSIONS}. The version running now is not counted. 0 turns rollback off.
                </FieldDescription>
              </Field>
              <Field data-invalid={!daysValid || undefined}>
                <FieldLabel htmlFor="rollbackKeepDays">Remove versions older than (days)</FieldLabel>
                <Input
                  id="rollbackKeepDays"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={ROLLBACK_MAX_KEEP_DAYS}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  required
                />
                <FieldDescription>1 to {ROLLBACK_MAX_KEEP_DAYS}. A version past this is dropped even if it is one of the last few.</FieldDescription>
              </Field>
            </div>

            <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
              Versions share most of their data, so keeping a few costs far less than the sum of their sizes. The version an app is
              running, and any app you stopped, are never removed.
            </p>
          </FieldGroup>
        </CardContent>

        <CardFooter>
          <Button type="submit" isDisabled={!isDirty || !versionsValid || !daysValid || save.isPending}>
            {save.isPending && <Spinner className="size-4" />}
            {save.isPending ? "Saving..." : "Save changes"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

export function RollbackRetentionCard() {
  const retention = trpc.diskUsage.getRollbackRetention.useQuery();

  if (!retention.data) {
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

  return <RollbackRetentionForm retention={retention.data} />;
}
