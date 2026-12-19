"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Clock01Icon, PlayIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { trpc } from "@/app/providers";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { choiceToCron, cronToChoice, describeSchedule, WEEKDAYS, type ScheduleKind } from "@/lib/auto-prune-schedule";
import { formatBytes } from "@/lib/format-bytes";
import { formatRelativeTime } from "@/lib/format-relative-time";
import { cn } from "@/lib/utils";

const FREQUENCIES: Array<{ value: ScheduleKind; label: string }> = [
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "every12h", label: "Every 12 hours" },
  { value: "every6h", label: "Every 6 hours" },
  { value: "custom", label: "Custom schedule" },
];

// Mirrors what diskUsage.getAutoPrune returns (dates may arrive as strings, depending on the transport).
interface Settings {
  enabled: boolean;
  schedule: string;
  images: boolean;
  containers: boolean;
  buildCache: boolean;
  nextRunAt: Date | string | null;
  lastRunAt: Date | string | null;
  lastStatus: "success" | "failed" | null;
  lastReclaimedBytes: number | null;
  lastError: string | null;
  timeZone: string;
}

function formatInServerTime(date: Date, timeZone: string): string {
  try {
    return date.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone });
  } catch {
    return date.toLocaleString();
  }
}

function AutoCleanupForm({ settings }: { settings: Settings }) {
  const utils = trpc.useUtils();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [choice, setChoice] = useState(() => cronToChoice(settings.schedule));
  const [images, setImages] = useState(settings.images);
  const [containers, setContainers] = useState(settings.containers);
  const [buildCache, setBuildCache] = useState(settings.buildCache);

  const schedule = choiceToCron(choice);
  const nothingSelected = !images && !containers && !buildCache;
  const isDirty =
    enabled !== settings.enabled ||
    schedule !== settings.schedule ||
    images !== settings.images ||
    containers !== settings.containers ||
    buildCache !== settings.buildCache;

  const save = trpc.diskUsage.setAutoPrune.useMutation({
    onSuccess: () => {
      toast.success("Automatic cleanup saved");
      void utils.diskUsage.getAutoPrune.invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const cleanNow = trpc.diskUsage.runAutoPruneNow.useMutation({
    onSuccess: () => {
      toast.success("Cleaning up...");
      // The run saves its result and refreshes the snapshot when it finishes.
      setTimeout(() => {
        void utils.diskUsage.getAutoPrune.invalidate();
        void utils.diskUsage.getSnapshot.invalidate();
      }, 4000);
    },
    onError: (err) => toast.error(err.message),
  });

  const setKind = (kind: ScheduleKind) => setChoice((prev) => ({ ...prev, kind, custom: kind === "custom" && !prev.custom ? schedule : prev.custom }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Automatic cleanup</CardTitle>
        <CardDescription>Frees space on a schedule, so the server doesn&apos;t fill up with old images and build cache.</CardDescription>
        <CardAction>
          <Switch aria-label="Automatic cleanup" isSelected={enabled} onChange={setEnabled} />
        </CardAction>
      </CardHeader>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ enabled, schedule, images, containers, buildCache });
        }}
        className="contents"
      >
        <CardContent>
          <FieldGroup className={cn(!enabled && "opacity-60")}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="autoPruneFrequency">Run</FieldLabel>
                <Select selectedKey={choice.kind} onSelectionChange={(key) => setKind(key as ScheduleKind)} isDisabled={!enabled} className="w-full">
                  <SelectTrigger id="autoPruneFrequency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FREQUENCIES.map((option) => (
                      <SelectItem key={option.value} id={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {choice.kind === "weekly" && (
                <Field>
                  <FieldLabel htmlFor="autoPruneWeekday">On</FieldLabel>
                  <Select
                    selectedKey={String(choice.weekday)}
                    onSelectionChange={(key) => setChoice((prev) => ({ ...prev, weekday: Number(key) }))}
                    isDisabled={!enabled}
                    className="w-full"
                  >
                    <SelectTrigger id="autoPruneWeekday">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEEKDAYS.map((day, index) => (
                        <SelectItem key={day} id={String(index)}>
                          {day}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}

              {(choice.kind === "daily" || choice.kind === "weekly") && (
                <Field>
                  <FieldLabel htmlFor="autoPruneTime">At</FieldLabel>
                  <Input
                    id="autoPruneTime"
                    type="time"
                    value={choice.time}
                    onChange={(e) => setChoice((prev) => ({ ...prev, time: e.target.value }))}
                    disabled={!enabled}
                    required
                  />
                </Field>
              )}
            </div>

            {choice.kind === "custom" && (
              <Field>
                <FieldLabel htmlFor="autoPruneCron">Cron expression</FieldLabel>
                <Input
                  id="autoPruneCron"
                  value={choice.custom}
                  onChange={(e) => setChoice((prev) => ({ ...prev, custom: e.target.value }))}
                  placeholder="0 3 * * *"
                  className="font-mono"
                  disabled={!enabled}
                  required
                />
                <FieldDescription>Standard 5-field cron syntax, at most once an hour. For example &quot;0 3 * * *&quot; is every day at 3am.</FieldDescription>
              </Field>
            )}

            <p className="flex items-start gap-2 text-sm text-muted-foreground">
              <HugeiconsIcon icon={Clock01Icon} size={16} strokeWidth={2} className="mt-0.5 shrink-0" />
              <span>
                Uses the server&apos;s time ({settings.timeZone}).{" "}
                {enabled && settings.nextRunAt ? (
                  <>
                    Next cleanup: <span className="font-medium text-foreground">{formatInServerTime(new Date(settings.nextRunAt), settings.timeZone)}</span>.
                  </>
                ) : (
                  "Turned off, so nothing is cleaned automatically."
                )}
              </span>
            </p>

            <fieldset className="flex flex-col gap-3" disabled={!enabled}>
              <legend className="mb-1 text-sm font-medium">What to clean</legend>
              <Field orientation="horizontal" className="items-start gap-2">
                <Checkbox id="autoPruneImages" isSelected={images} onChange={setImages} isDisabled={!enabled} className="mt-0.5" />
                <div>
                  <FieldLabel htmlFor="autoPruneImages" className="font-normal">
                    Unused images
                  </FieldLabel>
                  <p className="text-xs text-muted-foreground">
                    Old versions nothing runs from. An app you stopped keeps its image, so it can start again.
                  </p>
                </div>
              </Field>
              <Field orientation="horizontal" className="items-start gap-2">
                <Checkbox id="autoPruneContainers" isSelected={containers} onChange={setContainers} isDisabled={!enabled} className="mt-0.5" />
                <div>
                  <FieldLabel htmlFor="autoPruneContainers" className="font-normal">
                    Leftover containers
                  </FieldLabel>
                  <p className="text-xs text-muted-foreground">
                    Remains of old or crashed runs, once over an hour old. Apps you stopped are not affected.
                  </p>
                </div>
              </Field>
              <Field orientation="horizontal" className="items-start gap-2">
                <Checkbox id="autoPruneBuildCache" isSelected={buildCache} onChange={setBuildCache} isDisabled={!enabled} className="mt-0.5" />
                <div>
                  <FieldLabel htmlFor="autoPruneBuildCache" className="font-normal">
                    Build cache
                  </FieldLabel>
                  <p className="text-xs text-muted-foreground">Makes the next build a little slower. Never affects running apps.</p>
                </div>
              </Field>
              {enabled && nothingSelected && <p className="text-sm text-destructive">Pick at least one thing to clean.</p>}
            </fieldset>

            <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
              Volumes, which hold your apps&apos; data, are never cleaned automatically. Running apps are never touched.
            </p>

            {settings.lastRunAt && (
              <p className="text-sm text-muted-foreground">
                Last cleanup: {formatRelativeTime(new Date(settings.lastRunAt))}
                {settings.lastStatus === "success" && settings.lastReclaimedBytes !== null && (
                  <>
                    {" "}
                    - freed <span className="font-medium text-foreground tabular-nums">{formatBytes(settings.lastReclaimedBytes)}</span>
                  </>
                )}
                {settings.lastStatus === "failed" && (
                  <span className="text-destructive"> - did not finish{settings.lastError ? `: ${settings.lastError}` : ""}</span>
                )}
              </p>
            )}
          </FieldGroup>
        </CardContent>

        <CardFooter className="flex-wrap gap-2">
          <Button type="submit" isDisabled={!isDirty || save.isPending || (enabled && nothingSelected)}>
            {save.isPending && <Spinner className="size-4" />}
            {save.isPending ? "Saving..." : "Save changes"}
          </Button>
          <Button
            type="button"
            variant="outline"
            isDisabled={cleanNow.isPending || isDirty || nothingSelected}
            onPress={() => cleanNow.mutate()}
          >
            {cleanNow.isPending ? <Spinner className="size-4" /> : <HugeiconsIcon icon={PlayIcon} size={14} strokeWidth={2} />}
            Clean now
          </Button>
          {isDirty && <p className="text-xs text-muted-foreground">Save your changes before cleaning now.</p>}
          {!isDirty && <p className="text-xs text-muted-foreground">Schedule: {describeSchedule(settings.schedule)}</p>}
        </CardFooter>
      </form>
    </Card>
  );
}

export function AutoCleanupCard() {
  const settings = trpc.diskUsage.getAutoPrune.useQuery(undefined, { refetchInterval: 15_000 });

  if (!settings.data) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-44" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-16 w-full" />
        </CardContent>
      </Card>
    );
  }

  return <AutoCleanupForm settings={settings.data} />;
}
