import { restartService, rewriteTraefikStaticConfig, setServiceLogRotation, writeTraefikStaticConfig } from "@openploy/docker";
import { renderTraefikStaticConfig } from "@openploy/traefik";

// install.sh always deploys the stack as "openploy" (docker stack deploy -c
// stack.yml openploy) with these exact volume/service names - same convention
// as sync-platform-domain.ts's PLATFORM_WEB_SERVICE_NAME, overridable for
// non-default install setups.
function getStaticVolume(): string {
  return process.env.TRAEFIK_STATIC_VOLUME ?? "traefik_static";
}

function getAcmeVolume(): string {
  return process.env.TRAEFIK_ACME_VOLUME ?? "traefik_acme";
}

export function getTraefikServiceName(): string {
  return process.env.TRAEFIK_SERVICE_NAME ?? "openploy_traefik";
}

/**
 * Rewrites Traefik's static config with the given ACME email and forces a
 * restart so it actually re-reads it - Traefik only loads static config at
 * startup, it isn't hot-reloaded the way the dynamic per-domain files are.
 * rewriteTraefikStaticConfig also wipes the stored ACME account, which is
 * required (not optional) for the new email to actually register with Let's
 * Encrypt - see its own docstring in packages/docker.
 */
export async function setAcmeEmail(email: string, options: { accessLog?: boolean } = {}): Promise<void> {
  // The access log is part of the same file, so changing the email must not
  // quietly switch web analytics off (or on).
  const content = renderTraefikStaticConfig(email, { accessLog: options.accessLog ?? false });
  await rewriteTraefikStaticConfig(getStaticVolume(), getAcmeVolume(), content);
  await restartService(getTraefikServiceName());
}

// How much access log Traefik keeps in its container log: 3 files of 10 MB.
// The analytics worker reads it every minute, so this is far more than one
// interval needs (roughly 75,000 requests) while keeping a busy site from
// ever filling the disk.
const ACCESS_LOG_MAX_SIZE_MB = 10;
const ACCESS_LOG_MAX_FILES = 3;

/**
 * Makes Traefik's static config match the web analytics setting: with the
 * access log when on, without when off. Unlike setAcmeEmail it leaves the
 * ACME account and issued certificates alone. Traefik only reads static
 * config at startup, so this restarts it (a few seconds of dropped
 * connections) - which is why analytics is an explicit owner switch.
 */
export async function applyAnalyticsAccessLog(acmeEmail: string | null, enabled: boolean): Promise<void> {
  await writeTraefikStaticConfig(getStaticVolume(), renderTraefikStaticConfig(acmeEmail, { accessLog: enabled }));
  if (enabled) {
    // Caps the log's size and restarts Traefik in the same update.
    await setServiceLogRotation(getTraefikServiceName(), { maxSizeMb: ACCESS_LOG_MAX_SIZE_MB, maxFiles: ACCESS_LOG_MAX_FILES });
  } else {
    await restartService(getTraefikServiceName());
  }
}
