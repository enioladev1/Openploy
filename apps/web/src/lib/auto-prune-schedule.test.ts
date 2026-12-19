import { describe, expect, it } from "vitest";
import { choiceToCron, cronToChoice, DEFAULT_SCHEDULE_CHOICE, describeSchedule } from "./auto-prune-schedule";

const choice = (overrides: Partial<ReturnType<typeof cronToChoice>>) => ({ ...cronToChoice("0 0 * * *"), ...overrides });

describe("cronToChoice", () => {
  it("reads the default as every day at midnight", () => {
    expect(DEFAULT_SCHEDULE_CHOICE).toMatchObject({ kind: "daily", time: "00:00" });
  });

  it("reads daily and weekly times, zero-padded", () => {
    expect(cronToChoice("30 3 * * *")).toMatchObject({ kind: "daily", time: "03:30" });
    expect(cronToChoice("5 14 * * 3")).toMatchObject({ kind: "weekly", time: "14:05", weekday: 3 });
  });

  it("recognises the every-N-hours presets", () => {
    expect(cronToChoice("0 */12 * * *").kind).toBe("every12h");
    expect(cronToChoice("0 */6 * * *").kind).toBe("every6h");
  });

  it("treats anything else as custom and keeps the expression", () => {
    expect(cronToChoice("0 3 1 * *")).toMatchObject({ kind: "custom", custom: "0 3 1 * *" });
    expect(cronToChoice("0 0,12 * * *").kind).toBe("custom");
    expect(cronToChoice("99 99 * * *").kind).toBe("custom");
  });
});

describe("choiceToCron", () => {
  it("builds daily and weekly expressions from the time", () => {
    expect(choiceToCron(choice({ kind: "daily", time: "03:30" }))).toBe("30 3 * * *");
    expect(choiceToCron(choice({ kind: "weekly", time: "14:05", weekday: 3 }))).toBe("5 14 * * 3");
  });

  it("falls back to midnight when the time is blank or invalid", () => {
    expect(choiceToCron(choice({ kind: "daily", time: "" }))).toBe("0 0 * * *");
    expect(choiceToCron(choice({ kind: "daily", time: "25:99" }))).toBe("0 0 * * *");
  });

  it("passes presets and custom expressions through", () => {
    expect(choiceToCron(choice({ kind: "every12h" }))).toBe("0 */12 * * *");
    expect(choiceToCron(choice({ kind: "custom", custom: "  0 4 * * 1-5 " }))).toBe("0 4 * * 1-5");
  });

  it("round-trips whatever the form can produce", () => {
    for (const cron of ["0 0 * * *", "45 23 * * *", "0 6 * * 0", "0 */12 * * *", "0 */6 * * *", "0 3 1 * *"]) {
      expect(choiceToCron(cronToChoice(cron))).toBe(cron);
    }
  });
});

describe("describeSchedule", () => {
  it("says it in plain words", () => {
    expect(describeSchedule("0 0 * * *")).toBe("Every day at 00:00");
    expect(describeSchedule("0 3 * * 0")).toBe("Every Sunday at 03:00");
    expect(describeSchedule("0 */12 * * *")).toBe("Every 12 hours");
    expect(describeSchedule("0 3 1 * *")).toBe("Custom schedule (0 3 1 * *)");
  });
});
