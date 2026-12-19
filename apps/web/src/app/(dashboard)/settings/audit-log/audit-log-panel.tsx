"use client";

import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, HistoryIcon } from "@hugeicons/core-free-icons";
import { trpc } from "@/app/providers";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelativeTime, groupByDay } from "@/lib/format-relative-time";
import { classifyMetadataValue } from "@/lib/audit-metadata";
import { initialsOf } from "@/lib/initials";

function metadataEntries(metadata: Record<string, unknown> | null): Array<[string, unknown]> {
  return metadata ? Object.entries(metadata) : [];
}

const DETAIL_CLASS = "max-w-full rounded-lg bg-muted px-2 py-1 text-xs [overflow-wrap:anywhere]";

/** One audit detail: short values sit next to their name, long ones open on click. */
function MetadataDetail({ name, value }: { name: string; value: unknown }) {
  const display = classifyMetadataValue(value);

  if (display.kind === "inline") {
    return (
      <div className={DETAIL_CLASS}>
        <dt className="inline text-muted-foreground">{name}</dt>
        <dd className="ml-1.5 inline font-mono">{display.text}</dd>
      </div>
    );
  }

  const count = display.kind === "list" ? display.items.length : null;
  return (
    <details className={`group w-full ${DETAIL_CLASS}`}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 select-none [&::-webkit-details-marker]:hidden">
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={12}
          strokeWidth={2}
          className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        />
        <span className="text-muted-foreground">{name}</span>
        <span className="font-medium">{count !== null ? `${count} items` : "show"}</span>
      </summary>
      {display.kind === "list" ? (
        <ul className="mt-2 flex max-h-56 flex-wrap gap-1 overflow-y-auto">
          {display.items.map((item, index) => (
            <li key={`${item}-${index}`} className="rounded-md bg-background px-1.5 py-0.5 font-mono">
              {item}
            </li>
          ))}
        </ul>
      ) : (
        <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-background p-2 font-mono whitespace-pre-wrap">{display.text}</pre>
      )}
    </details>
  );
}

interface Entry {
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string | Date;
  actorName: string | null;
  actorEmail: string | null;
}

function EntryRow({ entry }: { entry: Entry }) {
  const createdAt = new Date(entry.createdAt);
  const details = metadataEntries(entry.metadata);

  return (
    <li className="flex flex-col gap-2.5 px-4 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <Badge variant="outline" className="max-w-full font-mono">
            {entry.action}
          </Badge>
          <span className="min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {entry.targetType}
            {entry.targetId && <span className="ml-1.5 font-mono text-xs">{entry.targetId.slice(0, 8)}</span>}
          </span>
        </div>
        <time dateTime={createdAt.toISOString()} title={createdAt.toLocaleString()} className="text-xs text-muted-foreground tabular-nums">
          {formatRelativeTime(createdAt)}
        </time>
      </div>

      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar size="sm">
          <AvatarFallback>{entry.actorName ? initialsOf(entry.actorName) : "?"}</AvatarFallback>
        </Avatar>
        {entry.actorName ? (
          <p className="min-w-0 text-sm [overflow-wrap:anywhere]">
            <span className="font-medium">{entry.actorName}</span>
            {entry.actorEmail && <span className="ml-2 text-muted-foreground">{entry.actorEmail}</span>}
          </p>
        ) : (
          <span className="text-sm text-muted-foreground">Unknown user</span>
        )}
      </div>

      {details.length > 0 && (
        <dl className="flex flex-wrap gap-1.5">
          {details.map(([key, value]) => (
            <MetadataDetail key={key} name={key} value={value} />
          ))}
        </dl>
      )}
    </li>
  );
}

function LogSkeleton() {
  return (
    <Card className="gap-0 py-0">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="flex flex-col gap-2.5 border-b px-6 py-4 last:border-0">
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-6 w-2/3" />
        </div>
      ))}
    </Card>
  );
}

export function AuditLogPanel() {
  const [page, setPage] = useState(1);
  const list = trpc.auditLog.list.useQuery({ page }, { refetchInterval: 10000, placeholderData: (prev) => prev });

  const data = list.data;
  if (!data) return <LogSkeleton />;

  if (data.items.length === 0) {
    return (
      <Card>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={HistoryIcon} size={20} strokeWidth={2} />
            </EmptyMedia>
            <EmptyTitle>No activity yet</EmptyTitle>
            <EmptyDescription>Sensitive actions - user changes, credential reveals, deletions - will show up here.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Card>
    );
  }

  const groups = groupByDay(data.items, (entry) => new Date(entry.createdAt));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground tabular-nums">{data.totalCount} events</p>

      <Card className="gap-0 py-0">
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label} className="border-t first:border-t-0">
            <h2 className="border-b bg-muted/40 px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase sm:px-6">
              {group.label}
            </h2>
            <ul className="divide-y">
              {group.items.map((entry) => (
                <EntryRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </section>
        ))}

        {data.totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-6">
            <p className="text-sm text-muted-foreground tabular-nums">
              Page {data.page} of {data.totalPages}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" isDisabled={page <= 1} onPress={() => setPage((p) => Math.max(1, p - 1))}>
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                isDisabled={page >= data.totalPages}
                onPress={() => setPage((p) => Math.min(data.totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
