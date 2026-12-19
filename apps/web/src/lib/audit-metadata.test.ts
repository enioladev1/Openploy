import { describe, expect, it } from "vitest";
import { classifyMetadataValue } from "./audit-metadata";

describe("classifyMetadataValue", () => {
  it("shows short scalars inline", () => {
    expect(classifyMetadataValue("runtime")).toEqual({ kind: "inline", text: "runtime" });
    expect(classifyMetadataValue(42)).toEqual({ kind: "inline", text: "42" });
    expect(classifyMetadataValue(true)).toEqual({ kind: "inline", text: "true" });
    expect(classifyMetadataValue(null)).toEqual({ kind: "inline", text: "null" });
  });

  it('shows an empty list or object as "none"', () => {
    expect(classifyMetadataValue([])).toEqual({ kind: "inline", text: "none" });
    expect(classifyMetadataValue({})).toEqual({ kind: "inline", text: "none" });
  });

  it("keeps a couple of short list items inline", () => {
    expect(classifyMetadataValue(["A_KEY", "B_KEY"])).toEqual({ kind: "inline", text: "A_KEY, B_KEY" });
  });

  it("puts a long list behind a toggle, item by item", () => {
    const names = Array.from({ length: 60 }, (_, i) => `ENV_VAR_${i}`);
    expect(classifyMetadataValue(names)).toEqual({ kind: "list", items: names });
  });

  it("collapses a short list whose items are long", () => {
    const result = classifyMetadataValue(["x".repeat(40), "y".repeat(40)]);
    expect(result.kind).toBe("list");
  });

  it("collapses long text and nested data", () => {
    expect(classifyMetadataValue("z".repeat(200)).kind).toBe("text");
    expect(classifyMetadataValue([{ a: 1 }, { b: 2 }]).kind).toBe("text");
    expect(classifyMetadataValue({ previous: { schedule: "0 0 * * *", enabled: true }, next: { schedule: "0 3 * * *" } }).kind).toBe("text");
  });

  it("keeps a small object inline", () => {
    expect(classifyMetadataValue({ a: 1 })).toEqual({ kind: "inline", text: '{"a":1}' });
  });
});
