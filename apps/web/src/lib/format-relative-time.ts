const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then a short date. Future times read as "just now". */
export function formatRelativeTime(date: Date, now: Date = new Date()): string {
  const diff = now.getTime() - date.getTime();
  if (diff < 45_000) return "just now";
  if (diff < HOUR) return `${Math.max(1, Math.floor(diff / MINUTE))} min ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)} h ago`;
  if (diff < 7 * DAY) {
    const days = Math.floor(diff / DAY);
    return days === 1 ? "yesterday" : `${days} days ago`;
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Heading for a day-grouped list: "Today", "Yesterday", or "Monday, Dec 8". Uses local calendar days. */
export function formatDayLabel(date: Date, now: Date = new Date()): string {
  // Round, not floor: a calendar day is 23 or 25 hours across a DST change.
  const daysAgo = Math.round((startOfDay(now) - startOfDay(date)) / DAY);
  if (daysAgo <= 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** Splits an already-sorted list into consecutive runs that fall on the same local calendar day. */
export function groupByDay<T>(items: T[], getDate: (item: T) => Date, now: Date = new Date()): Array<{ label: string; items: T[] }> {
  const groups: Array<{ label: string; day: number; items: T[] }> = [];
  for (const item of items) {
    const date = getDate(item);
    const day = startOfDay(date);
    const last = groups[groups.length - 1];
    if (last && last.day === day) {
      last.items.push(item);
    } else {
      groups.push({ label: formatDayLabel(date, now), day, items: [item] });
    }
  }
  return groups.map(({ label, items: groupItems }) => ({ label, items: groupItems }));
}
