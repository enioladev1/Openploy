import { describe, expect, it } from "vitest";
import { formatDayLabel, formatRelativeTime, groupByDay } from "./format-relative-time";

const now = new Date(2026, 11, 19, 15, 0, 0); // Dec 19 2026, 15:00 local

function ago(ms: number): Date {
  return new Date(now.getTime() - ms);
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("formatRelativeTime", () => {
  it("says just now for the last moments and for clock skew into the future", () => {
    expect(formatRelativeTime(ago(10_000), now)).toBe("just now");
    expect(formatRelativeTime(ago(-5 * MIN), now)).toBe("just now");
  });

  it("uses minutes, then hours, then days", () => {
    expect(formatRelativeTime(ago(50_000), now)).toBe("1 min ago");
    expect(formatRelativeTime(ago(12 * MIN + 30_000), now)).toBe("12 min ago");
    expect(formatRelativeTime(ago(3 * HOUR + 10 * MIN), now)).toBe("3 h ago");
    expect(formatRelativeTime(ago(23 * HOUR + 59 * MIN), now)).toBe("23 h ago");
    expect(formatRelativeTime(ago(DAY + HOUR), now)).toBe("yesterday");
    expect(formatRelativeTime(ago(4 * DAY + HOUR), now)).toBe("4 days ago");
  });

  it("falls back to a short date after a week, adding the year only for other years", () => {
    expect(formatRelativeTime(ago(10 * DAY), now)).toMatch(/Dec/);
    expect(formatRelativeTime(ago(10 * DAY), now)).not.toMatch(/2026/);
    expect(formatRelativeTime(new Date(2025, 5, 1), now)).toMatch(/2025/);
  });
});

describe("formatDayLabel", () => {
  it("labels today and yesterday by calendar day, not by 24-hour windows", () => {
    expect(formatDayLabel(new Date(2026, 11, 19, 0, 5), now)).toBe("Today");
    expect(formatDayLabel(new Date(2026, 11, 18, 23, 55), now)).toBe("Yesterday");
  });

  it("names the weekday for older days", () => {
    expect(formatDayLabel(new Date(2026, 11, 14, 9, 0), now)).toMatch(/Monday/);
  });
});

describe("groupByDay", () => {
  it("groups consecutive entries on the same day, keeping order", () => {
    const entries = [
      { id: "a", at: new Date(2026, 11, 19, 14, 0) },
      { id: "b", at: new Date(2026, 11, 19, 9, 0) },
      { id: "c", at: new Date(2026, 11, 18, 22, 0) },
      { id: "d", at: new Date(2026, 11, 18, 8, 0) },
      { id: "e", at: new Date(2026, 11, 14, 8, 0) },
    ];
    const groups = groupByDay(entries, (e) => e.at, now);
    expect(groups.map((g) => g.label.split(",")[0])).toEqual(["Today", "Yesterday", "Monday"]);
    expect(groups.map((g) => g.items.map((e) => e.id))).toEqual([["a", "b"], ["c", "d"], ["e"]]);
  });

  it("returns nothing for an empty list", () => {
    expect(groupByDay([], () => now, now)).toEqual([]);
  });
});
