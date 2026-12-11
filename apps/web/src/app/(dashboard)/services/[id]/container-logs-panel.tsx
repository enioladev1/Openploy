"use client";

import { useEffect, useRef, useState } from "react";
import { trpc } from "@/app/providers";
import { CopyLogButton } from "@/components/copy-log-button";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { logLineColorClass } from "@/lib/log-line-color";
import { cn } from "@/lib/utils";
import { AiDebugButton } from "./ai-debug-button";

interface RuntimeLogLine {
  id: string;
  sequence: number;
  content: string;
}

const RECONNECT_DELAY_MS = 2000;

/**
 * Always tails whatever the service's current deployment is - unlike the
 * per-deployment build log viewer, this never "finishes": a container can run
 * for days, so the connection is expected to drop and reconnect repeatedly
 * (server caps each session), and reconnects carry the last-seen sequence via
 * ?since= so history never replays twice.
 *
 * The stream connection itself only opens once runtimeStatus is "running" -
 * connecting earlier (mid-build/mid-deploy, before any container exists yet)
 * just produced a noisy connect/404/reconnect loop with nothing useful to show.
 */
export function ContainerLogsPanel({
  serviceId,
  exposedInnerService,
}: {
  serviceId: string;
  /** Set for a compose stack: its logs are per inner service, starting with this one. */
  exposedInnerService?: string | undefined;
}) {
  const service = trpc.services.get.useQuery({ id: serviceId }, { refetchInterval: 4000 });
  const isCompose = exposedInnerService !== undefined;
  const logSources = trpc.services.containerLogSources.useQuery(
    { serviceId },
    { enabled: isCompose, refetchInterval: 5000 },
  );
  const [selectedSource, setSelectedSource] = useState<string | undefined>(exposedInnerService);
  const sourceOptions = isCompose
    ? [...new Set([exposedInnerService, ...(logSources.data ?? [])])].sort()
    : [];
  const isRunning = service.data?.runtimeStatus === "running";
  const currentDeploymentId = service.data?.currentDeploymentId ?? null;
  const debugContainerLog = trpc.aiDebug.debugContainerLog.useMutation();

  const [lines, setLines] = useState<RuntimeLogLine[]>([]);
  const [connected, setConnected] = useState(false);
  const lastSequenceRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Reconnecting on currentDeploymentId (not just isRunning) matters because a
  // redeploy of an already-running service flips runtimeStatus straight from
  // "running" to "running" - only currentDeploymentId actually changes, and
  // sequence numbers are scoped per-deployment so stale ones must be dropped.
  useEffect(() => {
    lastSequenceRef.current = 0;
    setLines([]);

    if (!isRunning) {
      setConnected(false);
      return;
    }

    let cancelled = false;
    let source: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (cancelled) return;
      const params = new URLSearchParams({ since: String(lastSequenceRef.current) });
      if (selectedSource) {
        params.set("source", selectedSource);
        // Lines from before logs were tagged by service all came from the exposed one.
        if (selectedSource === exposedInnerService) params.set("untagged", "1");
      }
      source = new EventSource(`/api/services/${serviceId}/container-logs/stream?${params}`);

      source.onopen = () => setConnected(true);

      source.onmessage = (event) => {
        const data = JSON.parse(event.data) as RuntimeLogLine;
        lastSequenceRef.current = data.sequence;
        setLines((prev) => [...prev, data]);
      };

      source.onerror = () => {
        setConnected(false);
        source?.close();
        if (!cancelled) reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
      };
    }

    connect();

    return () => {
      cancelled = true;
      source?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
    };
  }, [serviceId, isRunning, currentDeploymentId, selectedSource, exposedInnerService]);

  useEffect(() => {
    containerRef.current?.scrollTo({ top: containerRef.current.scrollHeight });
  }, [lines]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Container logs</CardTitle>
        <CardAction className="flex items-center gap-2">
          {sourceOptions.length > 1 && (
            <Select
              aria-label="Container"
              selectedKey={selectedSource ?? null}
              onSelectionChange={(key) => setSelectedSource(key === null ? undefined : String(key))}
              className="w-48"
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sourceOptions.map((name) => (
                  <SelectItem key={name} id={name} textValue={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <StatusBadge status={!isRunning ? "pending" : connected ? "live" : "connecting"} />
          {isRunning && <AiDebugButton onDebug={(providerId) => debugContainerLog.mutateAsync({ serviceId, providerId })} />}
          <CopyLogButton getText={() => lines.map((line) => line.content).join("\n")} />
        </CardAction>
      </CardHeader>
      <CardContent>
        <div
          ref={containerRef}
          className="max-h-96 min-w-0 overflow-x-hidden overflow-y-auto rounded-2xl bg-zinc-950 p-4 font-mono text-xs text-zinc-100"
        >
          {!isRunning ? (
            <span className="opacity-60">Container logs will appear once the service is running.</span>
          ) : lines.length === 0 ? (
            <span className="opacity-60">Waiting for container output...</span>
          ) : (
            lines.map((line) => (
              <div key={line.id} className={cn("whitespace-pre-wrap [overflow-wrap:anywhere]", logLineColorClass(line.content))}>
                {line.content}
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
