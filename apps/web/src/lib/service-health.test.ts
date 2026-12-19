import { describe, expect, it } from "vitest";
import { countByHealth, describeHealth, formatAge, formatUptime, healthBucket, sortByAttention, sortForStrip } from "./service-health";

const svc = (runtimeStatus: string, isDeploying = false, name = runtimeStatus) => ({ runtimeStatus, isDeploying, name });

describe("healthBucket", () => {
  it("treats an in-flight deploy as deploying whatever the runtime status says", () => {
    expect(healthBucket(svc("running", true))).toBe("deploying");
    expect(healthBucket(svc("unknown", true))).toBe("deploying");
  });

  it("maps runtime statuses to buckets", () => {
    expect(healthBucket(svc("running"))).toBe("running");
    expect(healthBucket(svc("pending"))).toBe("deploying");
    expect(healthBucket(svc("failed"))).toBe("failed");
    expect(healthBucket(svc("stopped"))).toBe("stopped");
    expect(healthBucket(svc("unknown"))).toBe("idle");
    expect(healthBucket(svc("something-new"))).toBe("idle");
  });
});

describe("countByHealth", () => {
  it("counts every bucket, zeros included", () => {
    expect(countByHealth([svc("running"), svc("running"), svc("failed"), svc("unknown", true)])).toEqual({
      running: 2,
      deploying: 1,
      failed: 1,
      stopped: 0,
      idle: 0,
    });
  });
});

describe("sortByAttention", () => {
  it("puts failed, then deploying first, keeping order within a bucket", () => {
    const sorted = sortByAttention([
      svc("running", false, "a"),
      svc("stopped", false, "b"),
      svc("failed", false, "c"),
      svc("running", false, "d"),
      svc("running", true, "e"),
      svc("unknown", false, "f"),
    ]);
    expect(sorted.map((s) => s.name)).toEqual(["c", "e", "a", "d", "b", "f"]);
  });
});

describe("sortForStrip", () => {
  it("groups healthy first and never-deployed last", () => {
    const sorted = sortForStrip([svc("unknown"), svc("failed"), svc("running"), svc("stopped"), svc("pending")]);
    expect(sorted.map((s) => s.runtimeStatus)).toEqual(["running", "pending", "failed", "stopped", "unknown"]);
  });
});

describe("describeHealth", () => {
  const counts = (partial: Partial<Record<"running" | "deploying" | "failed" | "stopped" | "idle", number>>) => ({
    running: 0,
    deploying: 0,
    failed: 0,
    stopped: 0,
    idle: 0,
    ...partial,
  });

  it("says when there's nothing yet", () => {
    expect(describeHealth(counts({}))).toBe("No services yet");
  });

  it("says when everything is running", () => {
    expect(describeHealth(counts({ running: 1 }))).toBe("1 service, running");
    expect(describeHealth(counts({ running: 4 }))).toBe("All 4 services running");
  });

  it("names only the non-zero problems, failures first", () => {
    expect(describeHealth(counts({ running: 3, failed: 1, deploying: 1 }))).toBe("3 of 5 running · 1 failed · 1 deploying");
    expect(describeHealth(counts({ idle: 2 }))).toBe("2 services · 2 not deployed");
    expect(describeHealth(counts({ stopped: 1 }))).toBe("1 service · 1 stopped");
  });
});

describe("formatAge", () => {
  it("rounds down to the largest whole unit", () => {
    expect(formatAge(10_000)).toBe("<1m");
    expect(formatAge(5 * 60_000)).toBe("5m");
    expect(formatAge(3 * 3_600_000 + 59 * 60_000)).toBe("3h");
    expect(formatAge(50 * 3_600_000)).toBe("2d");
    expect(formatAge(-1)).toBe("<1m");
  });
});

describe("formatUptime", () => {
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("shows minutes under an hour, and <1m for the first minute", () => {
    expect(formatUptime(10_000)).toBe("<1m");
    expect(formatUptime(14 * MIN)).toBe("14m");
    expect(formatUptime(59 * MIN + 59_000)).toBe("59m");
    expect(formatUptime(-1)).toBe("<1m");
  });

  it("keeps the minutes next to the hours", () => {
    expect(formatUptime(HOUR)).toBe("1h");
    expect(formatUptime(3 * HOUR + 12 * MIN)).toBe("3h 12m");
  });

  it("switches to days at 24 hours instead of counting hours", () => {
    expect(formatUptime(23 * HOUR + 59 * MIN)).toBe("23h 59m");
    expect(formatUptime(DAY)).toBe("1d");
    expect(formatUptime(DAY + 5 * MIN)).toBe("1d 5m");
    expect(formatUptime(2 * DAY)).toBe("2d");
  });

  it("lists days, hours and minutes together, dropping the ones that are zero", () => {
    expect(formatUptime(2 * DAY + 4 * HOUR + 30 * MIN)).toBe("2d 4h 30m");
    expect(formatUptime(2 * DAY + 4 * HOUR)).toBe("2d 4h");
    expect(formatUptime(40 * DAY + 3 * MIN)).toBe("40d 3m");
  });
});
