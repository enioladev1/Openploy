import { AUTO_PRUNE_DEFAULT_SCHEDULE } from "@openploy/shared";

export type ScheduleKind = "daily" | "weekly" | "every12h" | "every6h" | "custom";

export interface ScheduleChoice {
  kind: ScheduleKind;
  /** "HH:MM", 24-hour. Used by daily and weekly. */
  time: string;
  /** 0 (Sunday) to 6 (Saturday). Used by weekly. */
  weekday: number;
  /** The raw 5-field cron expression. Used by custom. */
  custom: string;
}

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const DAILY = /^(\d{1,2}) (\d{1,2}) \* \* \*$/;
const WEEKLY = /^(\d{1,2}) (\d{1,2}) \* \* ([0-6])$/;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function inRange(minute: number, hour: number): boolean {
  return minute >= 0 && minute <= 59 && hour >= 0 && hour <= 23;
}

/** Reads a saved cron expression back into the choices the form offers; anything it doesn't recognise is "custom". */
export function cronToChoice(cron: string): ScheduleChoice {
  const fallback = { time: "00:00", weekday: 0, custom: cron };
  const trimmed = cron.trim().replace(/\s+/g, " ");

  if (trimmed === "0 */12 * * *") return { ...fallback, kind: "every12h" };
  if (trimmed === "0 */6 * * *") return { ...fallback, kind: "every6h" };

  const daily = DAILY.exec(trimmed);
  if (daily && inRange(Number(daily[1]), Number(daily[2]))) {
    return { ...fallback, kind: "daily", time: `${pad(Number(daily[2]))}:${pad(Number(daily[1]))}` };
  }

  const weekly = WEEKLY.exec(trimmed);
  if (weekly && inRange(Number(weekly[1]), Number(weekly[2]))) {
    return { ...fallback, kind: "weekly", time: `${pad(Number(weekly[2]))}:${pad(Number(weekly[1]))}`, weekday: Number(weekly[3]) };
  }

  return { ...fallback, kind: "custom" };
}

/** The cron expression for the form's current choice. A blank or malformed time falls back to midnight. */
export function choiceToCron(choice: ScheduleChoice): string {
  if (choice.kind === "every12h") return "0 */12 * * *";
  if (choice.kind === "every6h") return "0 */6 * * *";
  if (choice.kind === "custom") return choice.custom.trim();

  const match = /^(\d{1,2}):(\d{2})$/.exec(choice.time);
  const hour = match ? Number(match[1]) : 0;
  const minute = match ? Number(match[2]) : 0;
  const [h, m] = inRange(minute, hour) ? [hour, minute] : [0, 0];
  return choice.kind === "weekly" ? `${m} ${h} * * ${choice.weekday}` : `${m} ${h} * * *`;
}

/** Plain-words summary of a saved schedule, e.g. "Every day at 00:00". */
export function describeSchedule(cron: string): string {
  const choice = cronToChoice(cron);
  switch (choice.kind) {
    case "daily":
      return `Every day at ${choice.time}`;
    case "weekly":
      return `Every ${WEEKDAYS[choice.weekday]} at ${choice.time}`;
    case "every12h":
      return "Every 12 hours";
    case "every6h":
      return "Every 6 hours";
    case "custom":
      return `Custom schedule (${cron})`;
  }
}

export const DEFAULT_SCHEDULE_CHOICE: ScheduleChoice = cronToChoice(AUTO_PRUNE_DEFAULT_SCHEDULE);
