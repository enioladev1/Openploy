export type UsageSeverity = "normal" | "high" | "critical";

/** Same thresholds the monitoring page has always used: amber from 75%, red from 90%. */
export function usageSeverity(percent: number): UsageSeverity {
  if (percent >= 90) return "critical";
  if (percent >= 75) return "high";
  return "normal";
}

export const SEVERITY_LABEL: Record<UsageSeverity, string> = {
  normal: "Healthy",
  high: "High",
  critical: "Critical",
};

// Full class names, not built from parts - Tailwind only generates what it can read.
// Badge colors match StatusBadge so a state looks the same everywhere.
export const SEVERITY_BADGE_CLASS: Record<UsageSeverity, string> = {
  normal: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  high: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  critical: "bg-destructive/10 text-destructive",
};

export const SEVERITY_BAR_CLASS: Record<UsageSeverity, string> = {
  normal: "[&_[data-slot=progress-indicator]]:bg-primary",
  high: "[&_[data-slot=progress-indicator]]:bg-amber-500",
  critical: "[&_[data-slot=progress-indicator]]:bg-destructive",
};

export const SEVERITY_TEXT_CLASS: Record<UsageSeverity, string> = {
  normal: "text-foreground",
  high: "text-amber-600 dark:text-amber-500",
  critical: "text-destructive",
};
