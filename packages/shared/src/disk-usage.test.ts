import { describe, expect, it } from "vitest";
import { AUTO_PRUNE_DEFAULT_SCHEDULE, autoPruneSettingsInputSchema, isAtLeastEvery, nextCronRun } from "./disk-usage";

const base = { enabled: true, schedule: AUTO_PRUNE_DEFAULT_SCHEDULE, images: true, containers: true, buildCache: true };

describe("nextCronRun", () => {
  it("finds the next midnight after a given time, in local time", () => {
    const from = new Date(2026, 11, 19, 15, 30, 0);
    expect(nextCronRun("0 0 * * *", from)).toEqual(new Date(2026, 11, 20, 0, 0, 0));
  });

  it("returns null for an invalid expression", () => {
    expect(nextCronRun("later", new Date())).toBeNull();
  });
});

describe("isAtLeastEvery", () => {
  it("accepts daily, weekly and hourly schedules", () => {
    expect(isAtLeastEvery("0 0 * * *", 60)).toBe(true);
    expect(isAtLeastEvery("30 3 * * 0", 60)).toBe(true);
    expect(isAtLeastEvery("0 * * * *", 60)).toBe(true);
    expect(isAtLeastEvery("0 */6 * * *", 60)).toBe(true);
  });

  it("rejects schedules that fire more often than the minimum", () => {
    expect(isAtLeastEvery("* * * * *", 60)).toBe(false);
    expect(isAtLeastEvery("*/30 * * * *", 60)).toBe(false);
    expect(isAtLeastEvery("0,10 * * * *", 60)).toBe(false);
  });

  it("rejects anything that isn't a cron expression", () => {
    expect(isAtLeastEvery("not a cron", 60)).toBe(false);
  });
});

describe("autoPruneSettingsInputSchema", () => {
  it("accepts the default settings", () => {
    expect(autoPruneSettingsInputSchema.safeParse(base).success).toBe(true);
  });

  it("explains why a too-frequent schedule is refused", () => {
    const result = autoPruneSettingsInputSchema.safeParse({ ...base, schedule: "*/5 * * * *" });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe("Cleanup can run at most once an hour");
  });

  it("needs something to clean while on, but lets you save with everything unticked when off", () => {
    const none = { ...base, images: false, containers: false, buildCache: false };
    expect(autoPruneSettingsInputSchema.safeParse(none).success).toBe(false);
    expect(autoPruneSettingsInputSchema.safeParse({ ...none, enabled: false }).success).toBe(true);
  });

  it("refuses a malformed schedule", () => {
    expect(autoPruneSettingsInputSchema.safeParse({ ...base, schedule: "every day" }).success).toBe(false);
  });
});
