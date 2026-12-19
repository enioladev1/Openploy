/** Formats a duration in milliseconds as "12s", "1m 5s", or "1h 2m" - always at most two units, dropping seconds once minutes are shown for an hour+ duration. */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/** Like formatDuration, but a run that finished within a second reads "<1s" instead of "0s" - which looks like it never ran. */
export function formatRunDuration(ms: number): string {
  return ms < 1000 ? "<1s" : formatDuration(ms);
}
