import { cn } from "@/lib/utils";

interface SparklineProps {
  /** Samples, oldest first. */
  values: number[];
  /** How many samples fit across the full width - a short history sits at the right edge and scrolls left. */
  capacity: number;
  max?: number;
  className?: string;
}

/**
 * A tiny trend line. Colored by the surrounding text color, so a parent can
 * tint it (e.g. amber when usage is high). Decorative: the numbers next to it
 * carry the same information, so it's hidden from screen readers.
 */
export function Sparkline({ values, capacity, max = 100, className }: SparklineProps) {
  const height = 40;
  const step = capacity > 1 ? 100 / (capacity - 1) : 100;
  const offset = capacity - values.length;
  const points = values.map((value, i) => {
    const clamped = Math.min(Math.max(value, 0), max);
    return { x: (offset + i) * step, y: height - (clamped / max) * (height - 4) - 2 };
  });

  const first = points[0];
  const last = points[points.length - 1];
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
  const area = first && last ? `${line} L${last.x.toFixed(2)} ${height} L${first.x.toFixed(2)} ${height} Z` : "";

  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true" className={cn("h-10 w-full", className)}>
      <line x1="0" y1={height - 0.5} x2="100" y2={height - 0.5} stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {points.length > 1 && (
        <>
          <path d={area} fill="currentColor" fillOpacity="0.12" />
          <path d={line} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </>
      )}
    </svg>
  );
}
