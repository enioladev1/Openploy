import { describe, expect, it } from "vitest";
import { usageSeverity } from "./usage-severity";

describe("usageSeverity", () => {
  it("switches at 75 and 90 percent", () => {
    expect(usageSeverity(0)).toBe("normal");
    expect(usageSeverity(74)).toBe("normal");
    expect(usageSeverity(75)).toBe("high");
    expect(usageSeverity(89)).toBe("high");
    expect(usageSeverity(90)).toBe("critical");
    expect(usageSeverity(100)).toBe("critical");
  });
});
