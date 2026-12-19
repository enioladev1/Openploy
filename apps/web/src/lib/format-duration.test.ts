import { describe, expect, it } from "vitest";
import { formatDuration, formatRunDuration } from "./format-duration";

describe("formatDuration", () => {
  it("formats sub-minute durations as seconds only", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(12_000)).toBe("12s");
    expect(formatDuration(59_000)).toBe("59s");
  });

  it("clamps negative durations to 0s", () => {
    expect(formatDuration(-500)).toBe("0s");
  });

  it("formats minute-scale durations as minutes and seconds", () => {
    expect(formatDuration(60_000)).toBe("1m 0s");
    expect(formatDuration(65_000)).toBe("1m 5s");
    expect(formatDuration(59 * 60_000 + 59_000)).toBe("59m 59s");
  });

  it("formats hour-scale durations as hours and minutes, dropping seconds", () => {
    expect(formatDuration(60 * 60_000)).toBe("1h 0m");
    expect(formatDuration(60 * 60_000 + 62_000)).toBe("1h 1m");
  });
});

describe("formatRunDuration", () => {
  it('shows "<1s" for runs under a second, including a clock that went backwards', () => {
    expect(formatRunDuration(0)).toBe("<1s");
    expect(formatRunDuration(420)).toBe("<1s");
    expect(formatRunDuration(-50)).toBe("<1s");
  });

  it("matches formatDuration from one second up", () => {
    expect(formatRunDuration(1000)).toBe("1s");
    expect(formatRunDuration(65_000)).toBe("1m 5s");
  });
});
