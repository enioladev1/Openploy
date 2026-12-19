"use client";

import { Fragment, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { StopIcon, UndoIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { trpc } from "@/app/providers";
import { DeploymentDuration } from "@/components/deployment-duration";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { LogViewer } from "./log-viewer";

const IN_FLIGHT_STATUSES = new Set(["queued", "building", "deploying"]);

interface DeploymentsPanelProps {
  serviceId: string;
  /** Shown in place of a commit message for deployments with none - application/compose default to a GitHub-flavored message, database provisioning needs its own since it was never triggered from a repo. */
  emptyCommitLabel?: string;
}

interface RollbackCandidate {
  id: string;
  label: string;
  version: string | null;
  hasSavedVariables: boolean;
  /** Made when the dialog opens, so a double-click or a retry can't queue two rollbacks. */
  idempotencyKey: string;
}

export function DeploymentsPanel({ serviceId, emptyCommitLabel = "Manual trigger, no commit info yet" }: DeploymentsPanelProps) {
  const [selectedDeploymentId, setSelectedDeploymentId] = useState<string | null>(null);
  const [rollbackCandidate, setRollbackCandidate] = useState<RollbackCandidate | null>(null);

  const utils = trpc.useUtils();
  const deployments = trpc.deployments.list.useQuery({ serviceId }, { refetchInterval: 4000 });
  const cancel = trpc.deployments.cancel.useMutation({
    onSuccess: () => {
      toast.success("Deployment canceled");
      void utils.deployments.list.invalidate({ serviceId });
    },
    onError: (err) => toast.error(err.message),
  });
  const rollback = trpc.deployments.rollback.useMutation({
    onSuccess: () => {
      toast.success("Rolling back...");
      setRollbackCandidate(null);
      void utils.deployments.list.invalidate({ serviceId });
    },
    onError: (err) => toast.error(err.message),
  });

  const anyInFlight = deployments.data?.some((deployment) => IN_FLIGHT_STATUSES.has(deployment.status)) ?? false;
  const anyCanRollback = deployments.data?.some((deployment) => deployment.canRollback) ?? false;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Deployments</CardTitle>
        {anyCanRollback && (
          <CardDescription>
            {anyInFlight
              ? "You can roll back to an earlier version once the running deployment finishes."
              : "Something broke? Roll back to an earlier version without rebuilding."}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {deployments.data?.length === 0 && <p className="text-sm text-muted-foreground">No deployments yet.</p>}

        {deployments.data && deployments.data.length > 0 && (
          <ItemGroup>
            {deployments.data.map((deployment) => (
              <Fragment key={deployment.id}>
                <Item
                  variant="outline"
                  size="sm"
                  role="button"
                  tabIndex={0}
                  className="cursor-pointer"
                  onClick={() => setSelectedDeploymentId((prev) => (prev === deployment.id ? null : deployment.id))}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    setSelectedDeploymentId((prev) => (prev === deployment.id ? null : deployment.id));
                  }}
                >
                  <ItemContent>
                    <ItemTitle>
                      <StatusBadge status={deployment.status} />
                      {deployment.commitMessage ?? emptyCommitLabel}
                      {deployment.isCurrent && <Badge variant="outline">Running now</Badge>}
                      {deployment.triggeredBy === "rollback" && <Badge variant="outline">Rollback</Badge>}
                    </ItemTitle>
                    <ItemDescription>
                      {deployment.commitSha?.slice(0, 7) ?? ""} {deployment.commitAuthor ?? ""}
                    </ItemDescription>
                  </ItemContent>
                  {/* stopPropagation - this row's onClick toggles the log viewer, which a click inside these actions must not also trigger */}
                  <ItemActions onClick={(e) => e.stopPropagation()}>
                    {IN_FLIGHT_STATUSES.has(deployment.status) && (
                      <Button
                        variant="outline"
                        size="sm"
                        isDisabled={cancel.isPending && cancel.variables?.deploymentId === deployment.id}
                        onPress={() => cancel.mutate({ serviceId, deploymentId: deployment.id })}
                      >
                        {cancel.isPending && cancel.variables?.deploymentId === deployment.id ? (
                          <Spinner className="size-4" />
                        ) : (
                          <HugeiconsIcon icon={StopIcon} size={14} strokeWidth={2} />
                        )}
                        Cancel
                      </Button>
                    )}
                    {deployment.canRollback && (
                      <Button
                        variant="outline"
                        size="sm"
                        isDisabled={anyInFlight}
                        onPress={() =>
                          setRollbackCandidate({
                            id: deployment.id,
                            label: deployment.commitMessage ?? emptyCommitLabel,
                            version: deployment.commitSha?.slice(0, 7) ?? null,
                            hasSavedVariables: deployment.hasSavedVariables,
                            idempotencyKey: crypto.randomUUID(),
                          })
                        }
                      >
                        <HugeiconsIcon icon={UndoIcon} size={14} strokeWidth={2} />
                        Roll back
                      </Button>
                    )}
                    {deployment.startedAt && (
                      <DeploymentDuration
                        status={deployment.status}
                        startedAt={deployment.startedAt}
                        finishedAt={deployment.finishedAt}
                      />
                    )}
                  </ItemActions>
                </Item>
                {selectedDeploymentId === deployment.id && <LogViewer deploymentId={deployment.id} serviceId={serviceId} />}
              </Fragment>
            ))}
          </ItemGroup>
        )}
      </CardContent>
      {rollbackCandidate && (
        <Dialog isOpen onOpenChange={(open) => !open && !rollback.isPending && setRollbackCandidate(null)} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Roll back to this version?</DialogTitle>
            <DialogDescription>
              <strong>{rollbackCandidate.label}</strong>
              {rollbackCandidate.version ? ` (${rollbackCandidate.version})` : ""} will run again, as a new deployment. Nothing is
              rebuilt, so it takes seconds.
            </DialogDescription>
          </DialogHeader>

          <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
            <li>
              <span className="font-medium text-foreground">Variables: </span>
              {rollbackCandidate.hasSavedVariables
                ? "restored to what this version ran with, so a bad variable change is undone too."
                : "this version has none saved (it was deployed before they were kept), so your current variables are used."}{" "}
              Your saved variables are not changed, so the next deploy still uses them.
            </li>
            <li className="rounded-2xl bg-muted/50 px-4 py-3">
              <span className="font-medium text-foreground">Database: </span>
              data and structure are not rolled back. If a newer version changed the database, take a backup first.
            </li>
          </ul>

          <DialogFooter>
            <Button variant="outline" isDisabled={rollback.isPending} onPress={() => setRollbackCandidate(null)}>
              Cancel
            </Button>
            <Button
              isDisabled={rollback.isPending}
              onPress={() =>
                rollback.mutate({
                  serviceId,
                  deploymentId: rollbackCandidate.id,
                  idempotencyKey: rollbackCandidate.idempotencyKey,
                })
              }
            >
              {rollback.isPending && <Spinner className="size-4" />}
              {rollback.isPending ? "Rolling back..." : "Roll back"}
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </Card>
  );
}
