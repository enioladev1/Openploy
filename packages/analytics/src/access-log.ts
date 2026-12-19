/** One request as Traefik's JSON access log describes it, reduced to what analytics needs. */
export interface AccessLogEntry {
  /** Our domains.id, recovered from the router name Traefik logged. */
  domainId: string;
  at: Date;
  clientIp: string;
  host: string;
  method: string;
  /** Path only. Traefik's RequestPath carries the query string too, so parseAccessLogLine strips it - tokens in URLs must never reach the database. */
  path: string;
  status: number;
  bytes: number;
  durationMs: number;
  userAgent: string;
  referer: string;
  accept: string;
}

/** Longer than any real access-log line (we log only a handful of short fields); anything bigger is not ours to parse. */
const MAX_LINE_LENGTH = 16 * 1024;

// packages/traefik/render.ts names routers "router-<domain id>", and the file
// provider appends "@file". The id is a uuid, so anything else (Traefik's own
// internal routers, the dashboard's) is not a service's domain.
const ROUTER_NAME = /^router-([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})@file$/;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function integer(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

/** "/login?token=abc#x" -> "/login". Cut before any length cap, so a long query can't push part of itself into what is kept. */
function pathWithoutQuery(rawPath: string): string {
  const path = rawPath.split(/[?#]/, 1)[0] ?? "";
  return path === "" ? "/" : path.slice(0, 500);
}

/**
 * Parses one line of Traefik's JSON access log. The line is untrusted input
 * (a visitor controls the path, user agent and referrer inside it), so every
 * field is type-checked and length-capped, and anything unexpected returns
 * null instead of throwing. Traefik's ordinary (non-JSON) log lines come
 * through the same stream and are simply not entries.
 */
export function parseAccessLogLine(line: string): AccessLogEntry | null {
  if (line.length > MAX_LINE_LENGTH || line.charCodeAt(0) !== 123 /* { */) return null;

  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const fields = raw as Record<string, unknown>;

  const router = ROUTER_NAME.exec(text(fields.RouterName, 120));
  if (!router) return null;

  const at = new Date(text(fields.StartUTC, 40));
  if (Number.isNaN(at.getTime())) return null;

  const status = integer(fields.DownstreamStatus);
  const clientIp = text(fields.ClientHost, 64);
  if (status < 100 || status > 599 || clientIp === "") return null;

  return {
    domainId: router[1]!.toLowerCase(),
    at,
    clientIp,
    host: text(fields.RequestHost, 253).toLowerCase(),
    method: text(fields.RequestMethod, 16).toUpperCase(),
    path: pathWithoutQuery(text(fields.RequestPath, 2000)),
    status,
    bytes: integer(fields.DownstreamContentSize),
    // Traefik logs Duration in nanoseconds.
    durationMs: Math.round(integer(fields.Duration) / 1e6),
    userAgent: text(fields["request_User-Agent"], 300),
    referer: text(fields["request_Referer"], 300),
    accept: text(fields["request_Accept"], 200),
  };
}
