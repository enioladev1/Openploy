"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { CubeIcon, Database02Icon, Delete02Icon, Layers02Icon, PackageIcon, ReloadIcon } from "@hugeicons/core-free-icons";
import { toast } from "sonner";
import { trpc } from "@/app/providers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { AutoCleanupCard } from "./auto-cleanup-card";
import { RollbackRetentionCard } from "./rollback-retention-card";
import { formatBytes } from "@/lib/format-bytes";
import { formatRelativeTime } from "@/lib/format-relative-time";
import { cn } from "@/lib/utils";

interface Category {
  key: string;
  title: string;
  totalCount: number;
  activeCount: number;
  totalBytes: number;
  reclaimableBytes: number;
}

// Shades of one ink rather than a rainbow: the app is neutral, and the
// legend and card icons say which segment is which.
const SEGMENT_CLASSES = ["bg-foreground", "bg-foreground/65", "bg-foreground/40", "bg-foreground/20"];

function StorageOverview({
  categories,
  checkedAt,
  isChecking,
  onRefresh,
}: {
  categories: Category[];
  checkedAt: Date | null;
  isChecking: boolean;
  onRefresh: () => void;
}) {
  const totalBytes = categories.reduce((sum, c) => sum + c.totalBytes, 0);
  const reclaimableBytes = categories.reduce((sum, c) => sum + c.reclaimableBytes, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Docker storage</CardTitle>
        <CardDescription>{checkedAt ? `Checked ${formatRelativeTime(checkedAt)}` : "Never checked yet"}</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" isDisabled={isChecking} onPress={onRefresh}>
            {isChecking ? <Spinner className="size-4" /> : <HugeiconsIcon icon={ReloadIcon} size={14} strokeWidth={2} />}
            Refresh
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="font-heading text-3xl font-semibold tabular-nums">{formatBytes(totalBytes)}</p>
          <p className="text-sm text-muted-foreground">
            {reclaimableBytes > 0 ? (
              <>
                <span className="font-medium text-foreground tabular-nums">{formatBytes(reclaimableBytes)}</span> can be reclaimed
              </>
            ) : (
              "Nothing to reclaim right now"
            )}
          </p>
        </div>

        <div
          role="img"
          aria-label={categories.map((c) => `${c.title} ${formatBytes(c.totalBytes)}`).join(", ")}
          className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
        >
          {categories.map((c, i) =>
            c.totalBytes > 0 && totalBytes > 0 ? (
              <span
                key={c.key}
                title={`${c.title}: ${formatBytes(c.totalBytes)}`}
                style={{ width: `${(c.totalBytes / totalBytes) * 100}%` }}
                className={cn("h-full min-w-1", SEGMENT_CLASSES[i])}
              />
            ) : null,
          )}
        </div>

        <ul className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          {categories.map((c, i) => (
            <li key={c.key} className="flex min-w-0 items-center gap-2">
              <span className={cn("size-2 shrink-0 rounded-[2px]", SEGMENT_CLASSES[i])} />
              <span className="truncate text-muted-foreground">{c.title}</span>
              <span className="ml-auto font-medium tabular-nums">{formatBytes(c.totalBytes)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

interface CategoryCardProps extends Category {
  icon: IconSvgElement;
  /** What the prune button does, or null when this category has no prune action. */
  onPrune?: () => void;
  isPruning?: boolean;
  note?: React.ReactNode;
}

function CategoryCard({ icon, title, totalCount, activeCount, totalBytes, reclaimableBytes, onPrune, isPruning, note }: CategoryCardProps) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <HugeiconsIcon icon={icon} size={16} strokeWidth={2} />
          </span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-1">
        <p className="font-heading text-2xl font-semibold tabular-nums">{formatBytes(totalBytes)}</p>
        <p className="text-sm text-muted-foreground tabular-nums">
          {activeCount} in use of {totalCount}
        </p>
        <p className={cn("mt-2 text-sm tabular-nums", reclaimableBytes > 0 ? "font-medium" : "text-muted-foreground")}>
          {reclaimableBytes > 0 ? `${formatBytes(reclaimableBytes)} reclaimable` : "Nothing to reclaim"}
        </p>
      </CardContent>
      {(onPrune || note) && (
        <CardFooter className="flex-col items-stretch gap-3">
          {note}
          {onPrune && (
            <Button variant="outline" size="sm" isDisabled={isPruning ?? false} onPress={onPrune}>
              {isPruning && <Spinner className="size-4" />}
              Prune {title.toLowerCase()}
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  );
}

export function DiskUsagePanel() {
  const utils = trpc.useUtils();
  const snapshot = trpc.diskUsage.getSnapshot.useQuery(undefined, { refetchInterval: 5000 });
  const [pruneAllImages, setPruneAllImages] = useState(false);
  const [volumeToDelete, setVolumeToDelete] = useState<string | null>(null);

  const invalidate = () => void utils.diskUsage.getSnapshot.invalidate();

  const check = trpc.diskUsage.check.useMutation({
    onSuccess: () => {
      toast.success("Checking disk usage...");
      invalidate();
    },
    onError: (err) => toast.error(err.message),
  });
  const pruneContainers = trpc.diskUsage.pruneContainers.useMutation({
    onSuccess: () => {
      toast.success("Pruning stopped containers...");
      invalidate();
    },
    onError: (err) => toast.error(err.message),
  });
  const pruneImages = trpc.diskUsage.pruneImages.useMutation({
    onSuccess: () => {
      toast.success("Pruning unused images...");
      invalidate();
    },
    onError: (err) => toast.error(err.message),
  });
  const pruneBuildCache = trpc.diskUsage.pruneBuildCache.useMutation({
    onSuccess: () => {
      toast.success("Pruning build cache...");
      invalidate();
    },
    onError: (err) => toast.error(err.message),
  });
  const removeVolume = trpc.diskUsage.removeOrphanedVolume.useMutation({
    onSuccess: () => {
      toast.success("Removing volume...");
      setVolumeToDelete(null);
      invalidate();
    },
    onError: (err) => toast.error(err.message),
  });

  const summary = snapshot.data?.summary;
  const orphanedVolumes = snapshot.data?.orphanedVolumes ?? [];

  return (
    <div className="flex flex-col gap-6">
      {!summary ? (
        <>
        <Card>
          <CardContent>
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <HugeiconsIcon icon={Database02Icon} size={20} strokeWidth={2} />
                </EmptyMedia>
                <EmptyTitle>No disk usage data yet</EmptyTitle>
                <EmptyDescription>Run a check to see what is using space on this server.</EmptyDescription>
              </EmptyHeader>
              <Button variant="outline" isDisabled={check.isPending} onPress={() => check.mutate()}>
                {check.isPending ? <Spinner className="size-4" /> : <HugeiconsIcon icon={ReloadIcon} size={14} strokeWidth={2} />}
                Check now
              </Button>
            </Empty>
          </CardContent>
        </Card>
        <AutoCleanupCard />
        <RollbackRetentionCard />
        </>
      ) : (
        <>
          <StorageOverview
            categories={[
              { key: "images", title: "Images", ...summary.images },
              { key: "containers", title: "Containers", ...summary.containers },
              { key: "volumes", title: "Volumes", ...summary.volumes },
              { key: "buildCache", title: "Build cache", ...summary.buildCache },
            ]}
            checkedAt={snapshot.data ? new Date(snapshot.data.checkedAt) : null}
            isChecking={check.isPending}
            onRefresh={() => check.mutate()}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <CategoryCard
              key="images"
              icon={PackageIcon}
              title="Images"
              {...summary.images}
              onPrune={() => pruneImages.mutate({ all: pruneAllImages })}
              isPruning={pruneImages.isPending}
              note={
                <Field orientation="horizontal" className="items-start gap-2">
                  <Checkbox id="prune-all-images" isSelected={pruneAllImages} onChange={setPruneAllImages} className="mt-0.5" />
                  <FieldLabel htmlFor="prune-all-images" className="text-xs leading-snug font-normal text-muted-foreground">
                    Also remove old deployment images, not just untagged ones
                  </FieldLabel>
                </Field>
              }
            />
            <CategoryCard
              key="containers"
              icon={CubeIcon}
              title="Containers"
              {...summary.containers}
              onPrune={() => pruneContainers.mutate()}
              isPruning={pruneContainers.isPending}
              note={
                <p className="text-xs leading-snug text-muted-foreground">
                  Clears leftovers from old or crashed runs. Apps you stopped are not affected - they stay and can start again.
                </p>
              }
            />
            <CategoryCard
              key="volumes"
              icon={Database02Icon}
              title="Volumes"
              {...summary.volumes}
              note={<p className="text-xs leading-snug text-muted-foreground">Volumes hold app data, so they are never pruned in bulk. Leftovers from deleted services are listed below.</p>}
            />
            <CategoryCard
              key="buildCache"
              icon={Layers02Icon}
              title="Build cache"
              {...summary.buildCache}
              onPrune={() => pruneBuildCache.mutate()}
              isPruning={pruneBuildCache.isPending}
              note={<p className="text-xs leading-snug text-muted-foreground">Makes the next build slower, but never touches running apps.</p>}
            />
          </div>

          <AutoCleanupCard />

          <RollbackRetentionCard />

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Orphaned volumes
                {orphanedVolumes.length > 0 && <Badge variant="secondary">{orphanedVolumes.length}</Badge>}
              </CardTitle>
              <CardDescription>Data volumes left behind by services that have since been deleted.</CardDescription>
            </CardHeader>
            <CardContent>
              {orphanedVolumes.length === 0 ? (
                <p className="rounded-2xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                  None found. Every volume belongs to a service that still exists.
                </p>
              ) : (
                <ItemGroup>
                  {orphanedVolumes.map((volume) => (
                    <Item key={volume.name} variant="outline" size="sm">
                      <ItemMedia variant="icon">
                        <HugeiconsIcon icon={Database02Icon} size={16} strokeWidth={2} />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle className="[overflow-wrap:anywhere]">{volume.name}</ItemTitle>
                        <ItemDescription>
                          {formatBytes(volume.sizeBytes)}
                          {volume.formerServiceId && ` - from a deleted service (${volume.formerServiceId.slice(0, 8)})`}
                        </ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        <Button variant="outline" size="sm" onPress={() => setVolumeToDelete(volume.name)}>
                          <HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={2} />
                          Delete
                        </Button>
                      </ItemActions>
                    </Item>
                  ))}
                </ItemGroup>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {volumeToDelete && (
        <Dialog isOpen onOpenChange={(open) => !open && setVolumeToDelete(null)} className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete volume</DialogTitle>
            <DialogDescription>
              Delete <strong>{volumeToDelete}</strong>? This permanently deletes its data. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" isDisabled={removeVolume.isPending} onPress={() => setVolumeToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isDisabled={removeVolume.isPending}
              onPress={() => removeVolume.mutate({ volumeName: volumeToDelete })}
            >
              {removeVolume.isPending && <Spinner className="size-4" />}
              {removeVolume.isPending ? "Deleting..." : "Confirm delete"}
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </div>
  );
}
