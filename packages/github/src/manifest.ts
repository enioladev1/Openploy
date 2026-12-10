// GitHub rejects App names over 34 characters, and a name must be unique
// across all of GitHub - hence the random suffix, so two instances (or a
// re-run setup) never collide on a plain "Openploy".
const APP_NAME_MAX_LENGTH = 34;
const APP_NAME_PREFIX = "Openploy";

/**
 * "Openploy-<first name>-<6 digits>", e.g. "Openploy-Eniola-482913". Only the
 * first word of the user's name is used (people often enter a full name), with
 * accents folded and anything outside [A-Za-z0-9-] dropped. Falls back to
 * "Openploy-<6 digits>" when nothing usable is left.
 */
export function buildAppName(userName: string, randomDigits: string): string {
  const firstName = (userName.trim().split(/\s+/)[0] ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  const room = APP_NAME_MAX_LENGTH - APP_NAME_PREFIX.length - randomDigits.length - 2; // two "-" separators
  const namePart = firstName.slice(0, room).replace(/-$/, "");

  return namePart ? `${APP_NAME_PREFIX}-${namePart}-${randomDigits}` : `${APP_NAME_PREFIX}-${randomDigits}`;
}

export interface AppManifestConfig {
  /** Public base URL of this platform instance, e.g. https://paas.example.com */
  baseUrl: string;
  name: string;
}

/**
 * Least-privilege by design: read-only Contents/Metadata (needed to clone and
 * build), read-only Pull requests (for a future PR-preview feature, not used
 * yet). No Administration, Actions, Deployments, or write access anywhere -
 * this platform never pushes to or reconfigures a user's repo.
 */
export function buildAppManifest(config: AppManifestConfig) {
  return {
    name: config.name,
    url: config.baseUrl,
    redirect_url: `${config.baseUrl}/api/github/manifest-callback`,
    // Without this, GitHub never redirects back to us after a user installs the
    // app - it just shows its own confirmation page and leaves the installation
    // unrecorded on our side. setup_on_update makes the same happen when the
    // admin later adds/removes repos from an existing installation.
    setup_url: `${config.baseUrl}/api/github/install-callback`,
    setup_on_update: true,
    hook_attributes: {
      url: `${config.baseUrl}/api/webhooks/github`,
    },
    public: false,
    default_permissions: {
      contents: "read",
      metadata: "read",
      pull_requests: "read",
    },
    // "installation" and "installation_repositories" are not valid entries here -
    // GitHub delivers those automatically to every installed app's webhook
    // regardless of default_events, they're not gated behind a subscribable permission.
    default_events: ["push"],
  };
}
