// Mirrors installer/traefik/traefik.yml exactly - that hand-written file is
// what a fresh install writes (bash has no Node available yet at that point
// in the bootstrap, so it can't call this instead), this is what the agent
// uses to *rewrite* the same file later with a real ACME email (see
// apps/agent/src/traefik-acme.ts). Keep the two in sync by hand if either changes.
export interface TraefikStaticConfigOptions {
  /** Web analytics: log one JSON line per request (see ACCESS_LOG_SECTION). Off unless an owner turned analytics on. */
  accessLog?: boolean;
}

// What analytics reads. Everything not named here is dropped at the source, so
// the log never holds more than analytics needs: no cookies or authorization
// headers, no usernames. Traefik's RequestPath still includes the query string
// (it can't be dropped separately), so analytics strips it before storing
// anything, and the log itself is size-capped (see traefik-acme.ts).
const ACCESS_LOG_SECTION = `
# Web analytics reads these lines (apps/agent's process-analytics-logs worker).
accessLog:
  format: json
  bufferingSize: 100
  fields:
    defaultMode: drop
    names:
      StartUTC: keep
      Duration: keep
      RouterName: keep
      ClientHost: keep
      RequestHost: keep
      RequestMethod: keep
      RequestPath: keep
      DownstreamStatus: keep
      DownstreamContentSize: keep
    headers:
      defaultMode: drop
      names:
        User-Agent: keep
        Referer: keep
        Accept: keep
`;

/**
 * acmeEmail is null on a fresh install before the first admin has signed up -
 * the same file the installer writes, which has no email line at all.
 */
export function renderTraefikStaticConfig(acmeEmail: string | null, options: TraefikStaticConfigOptions = {}): string {
  const emailLine = acmeEmail === null ? "" : `      email: "${acmeEmail}"\n`;
  return `# Static Traefik config, written once by the installer to /etc/openploy/traefik/traefik.yml.
# Per-service routes are never defined here - see packages/traefik, which
# renders one file per domain into providers.file.directory below.

entryPoints:
  web:
    address: ":80"
    http:
      redirections:
        entryPoint:
          to: websecure
          scheme: https
  websecure:
    address: ":443"
  # Not bound to :80/:443 - reachable only on the platform_internal overlay
  # network, and only ever proxied to by an authenticated, admin-only route
  # inside the platform itself. Never expose this publicly.
  traefik:
    address: "127.0.0.1:8080"

api:
  dashboard: true
  insecure: true # safe only because the "traefik" entrypoint above is not publicly reachable

providers:
  file:
    directory: /etc/traefik/dynamic
    watch: true

certificatesResolvers:
  letsencrypt:
    acme:
${emailLine}      storage: /etc/traefik/acme/acme.json
      httpChallenge:
        entryPoint: web

log:
  level: INFO
${options.accessLog ? ACCESS_LOG_SECTION : ""}`;
}
