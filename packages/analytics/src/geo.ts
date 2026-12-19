import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { type CountryResponse, Reader } from "maxmind";

// DB-IP's free country database (CC BY 4.0 - the dashboard credits it). It
// ships as an npm package, so lookups are fully offline: a visitor's IP
// address never leaves this server.
let reader: Reader<CountryResponse> | null = null;

function getReader(): Reader<CountryResponse> {
  if (!reader) {
    const databasePath = createRequire(import.meta.url).resolve("@ip-location-db/dbip-country-mmdb/dbip-country.mmdb");
    reader = new Reader<CountryResponse>(readFileSync(databasePath));
  }
  return reader;
}

/** "::ffff:1.2.3.4" is just an IPv4 address that arrived over an IPv6 socket. */
export function normalizeIp(ip: string): string {
  const trimmed = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  return mapped ? mapped[1]! : trimmed;
}

/** ISO 3166-1 alpha-2 code, or null for private, local or unknown addresses. */
export function lookupCountry(ip: string): string | null {
  try {
    // DB-IP's file has a flatter shape ({ country_code }) than MaxMind's own CountryResponse type describes.
    const record = getReader().get(normalizeIp(ip)) as unknown as { country_code?: unknown } | null;
    const code = record?.country_code;
    return typeof code === "string" && /^[A-Z]{2}$/.test(code) ? code : null;
  } catch {
    // Not an IP address at all.
    return null;
  }
}
