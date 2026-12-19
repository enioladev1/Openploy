"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { HugeiconsIcon } from "@hugeicons/react";
import { ChartLineData01Icon } from "@hugeicons/core-free-icons";
import { ANALYTICS_RANGES, type AnalyticsRange } from "@openploy/shared";
import { trpc } from "@/app/providers";
import { LinkButton } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { countryName } from "@/lib/analytics-geo";
import { formatBytes } from "@/lib/format-bytes";
import { cn } from "@/lib/utils";

// The map code loads only when someone opens this tab, and never on the server.
const AnalyticsGlobe = dynamic(() => import("./analytics-globe"), {
  ssr: false,
  loading: () => <Skeleton className="h-full min-h-[320px] w-full rounded-3xl" />,
});

const RANGE_LABELS: Record<AnalyticsRange, string> = {
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  "90d": "Last 90 days",
};

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat();

function formatPercent(fraction: number): string {
  if (fraction === 0) return "0%";
  const percent = fraction * 100;
  return percent < 1 ? "<1%" : `${percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`;
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h3 className="border-y border-border bg-muted/40 px-5 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground first:border-t-0">{children}</h3>;
}

function StatRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border px-5 py-2.5 last:border-b-0">
      <span className="text-sm">
        {label}
        {hint && <span className="ml-2 text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}

interface Bar {
  t: string;
  requests: number;
  pageviews: number;
  visitors: number | null;
}

function formatBucket(t: string, granularity: "hour" | "day"): string {
  const date = new Date(t);
  return granularity === "hour"
    ? date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
}

function TrafficChart({ series, granularity }: { series: Bar[]; granularity: "hour" | "day" }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const max = Math.max(1, ...series.map((bar) => bar.requests));
  const active = hovered === null ? null : series[hovered];

  return (
    <div>
      <div className="mb-2 min-h-5 text-xs text-muted-foreground" aria-live="polite">
        {active ? (
          <>
            <span className="font-medium text-foreground">{formatBucket(active.t, granularity)}</span>
            {" · "}
            {full.format(active.requests)} requests · {full.format(active.pageviews)} page views
            {active.visitors !== null && <> · {full.format(active.visitors)} visitors</>}
          </>
        ) : (
          "Hover a bar for the numbers."
        )}
      </div>
      <div
        role="img"
        aria-label={`Requests per ${granularity}: ${full.format(series.reduce((sum, bar) => sum + bar.requests, 0))} in total`}
        className="flex h-40 items-end gap-px"
        onMouseLeave={() => setHovered(null)}
      >
        {series.map((bar, index) => (
          <div
            key={bar.t}
            className="relative flex h-full min-w-0 flex-1 items-end"
            onMouseEnter={() => setHovered(index)}
          >
            <div
              className={cn("w-full rounded-t-sm bg-muted-foreground/25", hovered === index && "bg-muted-foreground/40")}
              style={{ height: `${(bar.requests / max) * 100}%`, minHeight: bar.requests > 0 ? 2 : 0 }}
            >
              <div
                className="absolute bottom-0 w-full rounded-t-sm bg-primary"
                style={{ height: `${(bar.pageviews / max) * 100}%`, minHeight: bar.pageviews > 0 ? 2 : 0 }}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted-foreground">
        <span>{series[0] ? formatBucket(series[0].t, granularity) : ""}</span>
        <span>{series.at(-1) ? formatBucket(series.at(-1)!.t, granularity) : ""}</span>
      </div>
      <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-muted-foreground/25" /> Requests
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm bg-primary" /> Page views
        </span>
      </div>
    </div>
  );
}

function ListRows({
  rows,
  total,
  emptyText = "Nothing yet",
}: {
  rows: Array<{ key: string; count: number }>;
  total: number;
  emptyText?: string;
}) {
  if (rows.length === 0) return <p className="px-5 py-2.5 text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.key} className="flex items-baseline justify-between gap-4 border-b border-border px-5 py-2 text-sm last:border-b-0">
          <span className="truncate" title={row.key}>
            {row.key}
          </span>
          <span className="shrink-0 tabular-nums">
            {full.format(row.count)}
            {total > 0 && <span className="ml-3 inline-block w-10 text-right text-xs text-muted-foreground">{formatPercent(row.count / total)}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AnalyticsPanel({ serviceId }: { serviceId: string }) {
  const [range, setRange] = useState<AnalyticsRange>("7d");
  const [includeBots, setIncludeBots] = useState(false);

  const settings = trpc.analytics.getSettings.useQuery();
  const overview = trpc.analytics.overview.useQuery(
    { serviceId, range, includeBots },
    { enabled: settings.data?.enabled === true, refetchInterval: 60_000, placeholderData: (previous) => previous },
  );

  const countryRows = useMemo(
    () => (overview.data?.countries ?? []).map((c) => ({ key: countryName(c.code), count: c.visitors })),
    [overview.data?.countries],
  );

  if (!settings.data) return <Skeleton className="h-96 w-full rounded-3xl" />;

  if (!settings.data.enabled) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={ChartLineData01Icon} size={20} strokeWidth={2} />
          </EmptyMedia>
          <EmptyTitle>Web analytics is off</EmptyTitle>
          <EmptyDescription>
            Turn it on to see where visitors come from, which pages they open and how busy this service is. An owner can do this in
            Settings.
          </EmptyDescription>
        </EmptyHeader>
        <LinkButton href="/settings/analytics" variant="outline">
          Open analytics settings
        </LinkButton>
      </Empty>
    );
  }

  const data = overview.data;
  if (!data) return <Skeleton className="h-96 w-full rounded-3xl" />;

  if (data.domainCount === 0) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HugeiconsIcon icon={ChartLineData01Icon} size={20} strokeWidth={2} />
          </EmptyMedia>
          <EmptyTitle>No domain yet</EmptyTitle>
          <EmptyDescription>Visits are counted as they come through a domain. Add one in the Domains tab and visits will show up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const noVisitsYet = data.totals.requests === 0 && data.totals.botRequests === 0 && data.totals.visitors === 0;
  const countryTotal = data.totals.visitors;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Field className="w-52">
          <FieldLabel htmlFor="analytics-range">Period</FieldLabel>
          <Select aria-label="Period" selectedKey={range} onSelectionChange={(key) => setRange(String(key) as AnalyticsRange)}>
            <SelectTrigger id="analytics-range">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ANALYTICS_RANGES.map((value) => (
                <SelectItem key={value} id={value}>
                  {RANGE_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field orientation="horizontal" className="w-auto items-center gap-2">
          <Switch id="analytics-bots" isSelected={includeBots} onChange={setIncludeBots} aria-label="Include bots" />
          <FieldLabel htmlFor="analytics-bots" className="font-normal">
            Include bots{data.totals.botRequests > 0 && ` (${compact.format(data.totals.botRequests)} requests)`}
          </FieldLabel>
        </Field>
      </div>

      {noVisitsYet && (
        <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
          No visits recorded in this period yet. Counting started when analytics was turned on, and new visits appear within a minute or
          two.
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-3xl border border-border bg-card lg:sticky lg:top-4">
          <div className="px-5 pb-2 pt-5">
            <h2 className="font-heading text-base font-medium">Where visitors are</h2>
            <p className="text-sm text-muted-foreground">Drag to turn the globe. Countries with visitors are coloured, darker for more.</p>
          </div>
          <div className="h-[520px]">
            <AnalyticsGlobe countries={data.countries} />
          </div>
        </section>

        <section className="overflow-hidden rounded-3xl border border-border bg-card">
          <SectionHeading>Overview</SectionHeading>
          <StatRow label="Visitors" value={compact.format(data.totals.visitors)} hint="unique per day" />
          <StatRow label="Page views" value={compact.format(data.totals.pageviews)} />
          <StatRow label={data.includeBots ? "Requests (with bots)" : "Requests"} value={compact.format(data.totals.requests)} />
          <StatRow label="Response time" value={data.totals.avgResponseMs > 0 ? `${full.format(data.totals.avgResponseMs)} ms` : "-"} hint="average" />
          <StatRow label="Errors" value={formatPercent(data.totals.errorRate)} hint="4xx and 5xx answers" />
          <StatRow label="Data sent" value={formatBytes(data.totals.bytes)} />

          <SectionHeading>Traffic - {RANGE_LABELS[data.range].toLowerCase()}, by {data.granularity}</SectionHeading>
          <div className="px-5 py-4">
            <TrafficChart series={data.series} granularity={data.granularity} />
          </div>

          <SectionHeading>Countries</SectionHeading>
          <ListRows rows={countryRows.slice(0, 12)} total={countryTotal} emptyText="No visitors with a known country yet" />
          {data.unknownCountryVisitors > 0 && (
            <p className="border-t border-border px-5 py-2 text-xs text-muted-foreground">
              {full.format(data.unknownCountryVisitors)} visitor{data.unknownCountryVisitors === 1 ? "" : "s"} from unknown locations not shown.
            </p>
          )}

          <SectionHeading>Top pages</SectionHeading>
          <ListRows rows={data.top.page} total={data.totals.pageviews} />
          <SectionHeading>Referrers</SectionHeading>
          <ListRows rows={data.top.referrer} total={data.totals.pageviews} />
          <SectionHeading>Browsers</SectionHeading>
          <ListRows rows={data.top.browser} total={data.totals.pageviews} />
          <SectionHeading>Operating systems</SectionHeading>
          <ListRows rows={data.top.os} total={data.totals.pageviews} />
          <SectionHeading>Devices</SectionHeading>
          <ListRows rows={data.top.device} total={data.totals.pageviews} />
        </section>
      </div>

      <p className="text-xs text-muted-foreground">
        Bots are never in visitors or the lists. IP geolocation by{" "}
        <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          DB-IP
        </a>
        .
      </p>
    </div>
  );
}
