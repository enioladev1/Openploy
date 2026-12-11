// Browser-safe: re-exported from the package index, which the web app's
// client components import. The node-only materializer lives in ./files,
// reachable as @openploy/compose/files.

/**
 * A text file shipped alongside a compose file (e.g. a template's Envoy config
 * or database init SQL). Paths are relative to the compose service's own
 * `files` directory, the same layout Dokploy templates use: a compose mount
 * of `../files/volumes/db/roles.sql` refers to the file stored at
 * `volumes/db/roles.sql`.
 */
export interface ComposeFile {
  path: string;
  content: string;
}

const FILES_PREFIX = "../files/";

/**
 * Canonical relative form of a stored file path or a `../files/...` mount
 * source - or null when it is empty or tries to climb out of the files
 * directory. Never used to touch the host filesystem (see
 * materializeComposeFiles), but still validated so a stray `..` can't make two
 * different spellings alias one file.
 */
export function normalizeComposeFilePath(raw: string): string | null {
  const trimmed = raw.trim().replace(/^\/+/, "");
  if (!trimmed) return null;
  // Hand-rolled rather than node:path - this module is also bundled for the
  // browser through the package index.
  const segments: string[] = [];
  for (const segment of trimmed.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.length === 0) return null;
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.length > 0 ? segments.join("/") : null;
}

/** The files-relative path a `../files/...` mount source points at, or null if the source isn't one (or is malformed). */
export function composeFilesMountPath(source: string): string | null {
  if (!source.startsWith(FILES_PREFIX)) return null;
  return normalizeComposeFilePath(source.slice(FILES_PREFIX.length));
}
