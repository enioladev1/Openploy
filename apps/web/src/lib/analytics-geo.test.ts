import { describe, expect, it } from "vitest";
import { type CountryFeature, countryName, featureCenter, visitorColor } from "./analytics-geo";

describe("countryName", () => {
  it("turns a code into a name", () => {
    expect(countryName("NG", "en")).toBe("Nigeria");
    expect(countryName("US", "en")).toBe("United States");
  });

  it("falls back to the code for anything it can't name", () => {
    expect(countryName("not a code", "en")).toBe("not a code");
  });
});

describe("visitorColor", () => {
  const from = "#bfdbfe";
  const to = "#1d4ed8";

  it("is the lightest shade for no visitors and the darkest for the busiest country", () => {
    expect(visitorColor(0, 100, from, to)).toBe(from);
    expect(visitorColor(100, 100, from, to)).toBe("rgb(29, 78, 216)");
  });

  it("keeps small countries visibly coloured (square-root scale)", () => {
    // 1% of the busiest is 10% of the way along, not 1%.
    const small = visitorColor(1, 100, from, to);
    expect(small).toBe(`rgb(${Math.round(191 + (29 - 191) * 0.1)}, ${Math.round(219 + (78 - 219) * 0.1)}, ${Math.round(254 + (216 - 254) * 0.1)})`);
  });

  it("never goes past the darkest shade", () => {
    expect(visitorColor(500, 100, from, to)).toBe("rgb(29, 78, 216)");
  });

  it("handles nothing to compare against", () => {
    expect(visitorColor(5, 0, from, to)).toBe(from);
  });
});

describe("featureCenter", () => {
  it("centres a simple polygon", () => {
    const feature: CountryFeature = {
      type: "Feature",
      properties: { iso2: "XX" },
      geometry: { type: "Polygon", coordinates: [[[10, 20], [30, 20], [30, 40], [10, 40], [10, 20]]] },
    };
    expect(featureCenter(feature)).toEqual({ lat: 30, lng: 20 });
  });

  it("uses the biggest landmass of a multi-part country", () => {
    const feature: CountryFeature = {
      type: "Feature",
      properties: { iso2: "XX" },
      geometry: {
        type: "MultiPolygon",
        coordinates: [
          [[[100, 0], [101, 0], [101, 1], [100, 1], [100, 0]]],
          [[[0, 0], [10, 0], [10, 10], [5, 12], [0, 10], [0, 0]]],
        ],
      },
    };
    expect(featureCenter(feature)).toEqual({ lat: 6, lng: 5 });
  });
});
