"use client";

import { useEffect, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { CpuIcon, HardDriveIcon, RamMemoryIcon } from "@hugeicons/core-free-icons";
import { trpc } from "@/app/providers";
import { Sparkline } from "@/components/sparkline";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBytes } from "@/lib/format-bytes";
import {
  SEVERITY_BADGE_CLASS,
  SEVERITY_BAR_CLASS,
  SEVERITY_LABEL,
  SEVERITY_TEXT_CLASS,
  usageSeverity,
} from "@/lib/usage-severity";
import { cn } from "@/lib/utils";

const POLL_MS = 4000;
/** About three minutes of samples at the poll rate. */
const HISTORY_SIZE = 45;

interface Detail {
  label: string;
  value: string;
}

interface StatCardProps {
  icon: IconSvgElement;
  title: string;
  percent: number;
  headline: string;
  caption: string;
  details: Detail[];
  /** Recent percent readings; omit for a figure that barely moves (disk). */
  history?: number[];
}

function StatCard({ icon, title, percent, headline, caption, details, history }: StatCardProps) {
  const severity = usageSeverity(percent);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <HugeiconsIcon icon={icon} size={16} strokeWidth={2} />
          </span>
          {title}
        </CardTitle>
        <CardAction>
          <Badge variant="outline" className={cn("border-transparent", SEVERITY_BADGE_CLASS[severity])}>
            {SEVERITY_LABEL[severity]}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-5">
        <div>
          <div className="flex items-baseline gap-2">
            <p className={cn("font-heading text-3xl font-semibold tabular-nums", SEVERITY_TEXT_CLASS[severity])}>{headline}</p>
            <p className="text-sm font-medium text-muted-foreground tabular-nums">{percent}%</p>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">{caption}</p>
        </div>

        <div className="flex flex-col gap-3">
          {history && (
            <div className={cn("flex flex-col gap-1", severity === "normal" ? "text-foreground/70" : SEVERITY_TEXT_CLASS[severity])}>
              <Sparkline values={history} capacity={HISTORY_SIZE} />
              <p className="text-xs text-muted-foreground">Last few minutes</p>
            </div>
          )}
          <Progress
            value={percent}
            minValue={0}
            maxValue={100}
            aria-label={`${title} usage`}
            className={cn("[&_[data-slot=progress-track]]:h-2", SEVERITY_BAR_CLASS[severity])}
          />
        </div>

        <dl className="mt-auto grid grid-cols-3 gap-3 border-t pt-4">
          {details.map((detail) => (
            <div key={detail.label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{detail.label}</dt>
              <dd className="mt-0.5 truncate text-sm font-medium tabular-nums">{detail.value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-8 w-28" />
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div>
          <Skeleton className="h-9 w-28" />
          <Skeleton className="mt-2 h-4 w-40" />
        </div>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-2 w-full" />
        <Skeleton className="h-10 w-full" />
      </CardContent>
    </Card>
  );
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

export function MonitoringPanel() {
  const stats = trpc.systemStats.get.useQuery(undefined, { refetchInterval: POLL_MS });
  const [history, setHistory] = useState<{ cpu: number[]; memory: number[] }>({ cpu: [], memory: [] });

  const data = stats.data;
  const updatedAt = stats.dataUpdatedAt;
  useEffect(() => {
    if (!data) return;
    const memoryPercent = data.memory.totalBytes > 0 ? Math.round((data.memory.usedBytes / data.memory.totalBytes) * 100) : 0;
    setHistory((prev) => ({
      cpu: [...prev.cpu, data.cpu.percent].slice(-HISTORY_SIZE),
      memory: [...prev.memory, memoryPercent].slice(-HISTORY_SIZE),
    }));
    // Keyed on the fetch time, not the data: an unchanged reading is still a new sample.
  }, [data, updatedAt]);

  if (!data) {
    if (stats.isError) {
      return <p className="text-sm text-destructive">{stats.error.message}</p>;
    }
    return (
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <StatCardSkeleton />
        <StatCardSkeleton />
        <StatCardSkeleton />
      </div>
    );
  }

  const { cpu, memory, disk } = data;
  const memPercent = memory.totalBytes > 0 ? Math.round((memory.usedBytes / memory.totalBytes) * 100) : 0;
  const diskPercent = disk.totalBytes > 0 ? Math.round((disk.usedBytes / disk.totalBytes) * 100) : 0;

  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full rounded-full bg-emerald-500/60 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
        </span>
        Live - refreshes every {POLL_MS / 1000} seconds
      </p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <StatCard
          icon={CpuIcon}
          title="CPU"
          percent={cpu.percent}
          headline={`${cpu.percent}%`}
          caption="Load across all cores"
          history={history.cpu}
          details={[
            { label: "Now", value: `${cpu.percent}%` },
            { label: "Average", value: `${average(history.cpu)}%` },
            { label: "Peak", value: `${Math.max(0, ...history.cpu)}%` },
          ]}
        />
        <StatCard
          icon={RamMemoryIcon}
          title="Memory"
          percent={memPercent}
          headline={formatBytes(memory.usedBytes)}
          caption={`of ${formatBytes(memory.totalBytes)} in use`}
          history={history.memory}
          details={[
            { label: "Used", value: formatBytes(memory.usedBytes) },
            { label: "Available", value: formatBytes(Math.max(0, memory.totalBytes - memory.usedBytes)) },
            { label: "Total", value: formatBytes(memory.totalBytes) },
          ]}
        />
        <StatCard
          icon={HardDriveIcon}
          title="Disk space"
          percent={diskPercent}
          headline={formatBytes(disk.usedBytes)}
          caption={`of ${formatBytes(disk.totalBytes)} in use`}
          details={[
            { label: "Used", value: formatBytes(disk.usedBytes) },
            { label: "Free", value: formatBytes(Math.max(0, disk.totalBytes - disk.usedBytes)) },
            { label: "Total", value: formatBytes(disk.totalBytes) },
          ]}
        />
      </div>
    </div>
  );
}
