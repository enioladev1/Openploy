import { describe, expect, it } from "vitest";
import { buildAppName } from "./manifest";

describe("buildAppName", () => {
  it("uses the first word of a full name", () => {
    expect(buildAppName("Eniola Dev", "482913")).toBe("Openploy-Eniola-482913");
  });

  it("uses a single-word name as is", () => {
    expect(buildAppName("eniola", "000123")).toBe("Openploy-eniola-000123");
  });

  it("ignores surrounding and repeated whitespace", () => {
    expect(buildAppName("   Ada    Lovelace ", "111111")).toBe("Openploy-Ada-111111");
  });

  it("folds accents and drops characters GitHub won't keep", () => {
    expect(buildAppName("José María", "222222")).toBe("Openploy-Jose-222222");
    expect(buildAppName("O'Brien!", "333333")).toBe("Openploy-OBrien-333333");
  });

  it("keeps the result within GitHub's 34-character limit", () => {
    const name = buildAppName("Maximiliankowalczykowski", "444444");
    expect(name.length).toBeLessThanOrEqual(34);
    expect(name).toBe("Openploy-Maximiliankowalczy-444444");
  });

  it("never leaves a dangling hyphen after truncation", () => {
    const name = buildAppName("abcdefghijklmnopq-rstu", "555555");
    expect(name).toBe("Openploy-abcdefghijklmnopq-555555");
  });

  it("falls back to prefix + digits when no usable name is left", () => {
    expect(buildAppName("", "666666")).toBe("Openploy-666666");
    expect(buildAppName("李雷", "777777")).toBe("Openploy-777777");
  });
});
