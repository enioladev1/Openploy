"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MIN_CPU_LIMIT, MIN_MEMORY_LIMIT_MB } from "@openploy/shared";
import { trpc } from "@/app/providers";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

/** Empty text means "no limit" - only a compose stack may leave one empty. */
function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

export function ResourcesPanel({ serviceId }: { serviceId: string }) {
  const utils = trpc.useUtils();
  const resources = trpc.services.getResources.useQuery({ serviceId });

  const [cpu, setCpu] = useState("");
  const [memory, setMemory] = useState("");

  const data = resources.data;
  useEffect(() => {
    if (!data) return;
    setCpu(data.cpuLimit === null ? "" : String(data.cpuLimit));
    setMemory(data.memoryLimitMb === null ? "" : String(data.memoryLimitMb));
  }, [data]);

  const update = trpc.services.updateResources.useMutation({
    onSuccess: () => {
      toast.success("Limits saved. The service is restarting to apply them.");
      void utils.services.getResources.invalidate({ serviceId });
    },
    onError: (err) => toast.error(err.message),
  });

  if (!data) return null;

  const isCompose = data.type === "compose";
  const cpuValue = parseNumber(cpu);
  const memoryValue = parseNumber(memory);

  // The same rules the server enforces, so the button explains itself before a round trip.
  let error: string | null = null;
  if (Number.isNaN(cpuValue) || Number.isNaN(memoryValue)) error = "Enter numbers only.";
  else if (!isCompose && (cpuValue === null || memoryValue === null)) error = "Set both limits.";
  else if (cpuValue !== null && cpuValue < MIN_CPU_LIMIT) error = `CPU must be at least ${MIN_CPU_LIMIT}.`;
  else if (cpuValue !== null && cpuValue > data.host.cpuCores) error = `This server has ${data.host.cpuCores} CPUs.`;
  else if (memoryValue !== null && (!Number.isInteger(memoryValue) || memoryValue < MIN_MEMORY_LIMIT_MB))
    error = `Memory must be a whole number of at least ${MIN_MEMORY_LIMIT_MB} MB.`;
  else if (memoryValue !== null && memoryValue > data.host.memoryMb) error = `This server has ${data.host.memoryMb} MB of memory.`;

  const unchanged = cpuValue === data.cpuLimit && memoryValue === data.memoryLimitMb;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Resources</CardTitle>
        <CardDescription>
          {isCompose
            ? "The most CPU and memory each container in this stack may use."
            : "The most CPU and memory this service may use."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex max-w-md flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (error) return;
            update.mutate({ serviceId, cpuLimit: cpuValue, memoryLimitMb: memoryValue });
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="cpuLimit">CPU (cores)</FieldLabel>
              <Input
                id="cpuLimit"
                inputMode="decimal"
                value={cpu}
                placeholder={isCompose ? "No limit" : "1"}
                onChange={(e) => setCpu(e.target.value)}
              />
              <FieldDescription>0.5 is half a core. This server has {data.host.cpuCores}.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="memoryLimitMb">Memory (MB)</FieldLabel>
              <Input
                id="memoryLimitMb"
                inputMode="numeric"
                value={memory}
                placeholder={isCompose ? "No limit" : "512"}
                onChange={(e) => setMemory(e.target.value)}
              />
              <FieldDescription>
                1024 MB is 1 GB. This server has {data.host.memoryMb} MB. A service that goes over is stopped and restarted.
              </FieldDescription>
            </Field>
          </FieldGroup>

          {error && !unchanged && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <p className="text-sm text-muted-foreground">
            These are ceilings, not reserved space. Services share what the server has, and only compete when they are all busy at once.
            {isCompose && " Leave a field empty for no limit."} Saving restarts the service.
          </p>

          <div>
            <Button type="submit" isDisabled={update.isPending || unchanged || error !== null}>
              {update.isPending && <Spinner className="size-4" />}
              {update.isPending ? "Saving..." : "Save limits"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
