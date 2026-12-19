export interface CountryFeature {
  type: "Feature";
  properties: { iso2: string };
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown };
}

/** "US" -> "United States" in the viewer's own language; falls back to the code itself. */
export function countryName(code: string, locale?: string): string {
  try {
    return new Intl.DisplayNames(locale ? [locale] : undefined, { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * The shade for a country with `visitors` out of the busiest country's `max`.
 * Square-root scaled, so a country with a tenth of the traffic is still
 * clearly coloured rather than lost next to a giant.
 */
export function visitorColor(visitors: number, max: number, from: string, to: string): string {
  if (visitors <= 0 || max <= 0) return from;
  const t = Math.min(1, Math.sqrt(visitors / max));
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  const channel = (i: 0 | 1 | 2) => Math.round(a[i] + (b[i] - a[i]) * t);
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

type Ring = number[][];

/** A representative point to turn the globe toward: the middle of the country's biggest landmass, so the USA is not centred on the Pacific because of Alaska and Hawaii. */
export function featureCenter(feature: CountryFeature): { lat: number; lng: number } | null {
  const polygons = (feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates) as Ring[][];
  let biggest: Ring | undefined;
  for (const polygon of polygons) {
    const outer = polygon[0];
    if (outer && (!biggest || outer.length > biggest.length)) biggest = outer;
  }
  if (!biggest || biggest.length === 0) return null;

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const point of biggest) {
    const [lng, lat] = point as [number, number];
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
}
