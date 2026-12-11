import { createHash } from "node:crypto";
import { posix } from "node:path";
import { composeFilesMountPath, normalizeComposeFilePath, type ComposeFile } from "./file-paths";
import type { ComposeDocument, ComposeVolumeEntry } from "./types";

export { composeFilesMountPath, normalizeComposeFilePath, type ComposeFile } from "./file-paths";

interface ParsedMount {
  source: string;
  target: string;
  readOnly: boolean;
}

function parseMount(entry: ComposeVolumeEntry): ParsedMount | null {
  if (typeof entry === "string") {
    const [source = "", target = "", mode = ""] = entry.split(":");
    if (!target) return null;
    return { source, target, readOnly: mode.split(",").includes("ro") };
  }
  if (!entry.source || !entry.target) return null;
  return { source: entry.source, target: entry.target, readOnly: Boolean((entry as { read_only?: boolean }).read_only) };
}

function shortHash(...parts: string[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part).update("\0");
  return hash.digest("hex");
}

export interface MaterializeComposeFilesOptions {
  /**
   * Prefix for the Swarm config objects' names - the stack name, so they are
   * unique per service and cleaned up by `docker stack rm`. Swarm caps names at
   * 64 characters; the prefix gets 13 more appended.
   */
  configNamePrefix: string;
  /** Absolute path of the file on disk that the docker CLI reads a config's contents from, by its config key. */
  configFilePath: (configKey: string) => string;
}

export interface MaterializedConfigFile {
  /** Where to write `content` before running `docker stack deploy`. */
  filePath: string;
  content: string;
}

/**
 * Rewrites every `../files/...` mount in the compose document so the stack
 * never bind-mounts anything from the host:
 *
 * - a mount of a stored file becomes a Swarm config (read-only, mounted at the
 *   same target), its contents read by the docker CLI from a file the caller
 *   writes into the stack's own directory;
 * - a mount of a directory becomes a named volume, with every stored file
 *   under that directory mounted on top of it as a config - so seeded files
 *   (e.g. an edge function's entrypoint) are present on first start and the
 *   directory stays writable around them. A read-only directory mount gets
 *   just the files, since a nested mount can't be created inside a read-only
 *   volume.
 *
 * Config names carry a content hash: Swarm configs are immutable, so a changed
 * file has to become a new config rather than an update of the old one.
 *
 * Run AFTER validateComposeSafety (with allowComposeFileMounts) - the configs
 * added here are platform-generated and the validator would reject a
 * user-authored top-level `configs:` block.
 */
export function materializeComposeFiles(
  doc: ComposeDocument,
  files: ComposeFile[],
  options: MaterializeComposeFilesOptions,
): MaterializedConfigFile[] {
  const stored = new Map<string, string>();
  for (const file of files) {
    const normalized = normalizeComposeFilePath(file.path);
    if (normalized) stored.set(normalized, file.content);
  }

  const topLevelConfigs: Record<string, { name: string; file: string }> = {};
  const writes = new Map<string, MaterializedConfigFile>();

  function configFor(relPath: string): string {
    const content = stored.get(relPath)!;
    const key = `files_${shortHash(relPath).slice(0, 12)}`;
    if (!topLevelConfigs[key]) {
      const filePath = options.configFilePath(key);
      topLevelConfigs[key] = { name: `${options.configNamePrefix}-${shortHash(relPath, content).slice(0, 12)}`, file: filePath };
      writes.set(key, { filePath, content });
    }
    return key;
  }

  for (const service of Object.values(doc.services ?? {})) {
    if (!service.volumes) continue;
    const keptVolumes: ComposeVolumeEntry[] = [];
    const serviceConfigs: Array<{ source: string; target: string }> = [];

    for (const entry of service.volumes) {
      const mount = parseMount(entry);
      const relPath = mount ? composeFilesMountPath(mount.source) : null;
      if (!mount || relPath === null) {
        keptVolumes.push(entry);
        continue;
      }

      if (stored.has(relPath)) {
        serviceConfigs.push({ source: configFor(relPath), target: mount.target });
        continue;
      }

      const nested = [...stored.keys()].filter((p) => p.startsWith(`${relPath}/`)).sort();
      if (!mount.readOnly || nested.length === 0) {
        const volumeName = `files_${relPath.replace(/[^A-Za-z0-9]+/g, "_")}`;
        doc.volumes = { ...doc.volumes, [volumeName]: doc.volumes?.[volumeName] ?? null };
        keptVolumes.push(`${volumeName}:${mount.target}${mount.readOnly ? ":ro" : ""}`);
      }
      for (const filePath of nested) {
        serviceConfigs.push({
          source: configFor(filePath),
          target: posix.join(mount.target, filePath.slice(relPath.length + 1)),
        });
      }
    }

    if (keptVolumes.length > 0) service.volumes = keptVolumes;
    else delete service.volumes;
    if (serviceConfigs.length > 0) {
      const existing = Array.isArray(service.configs) ? service.configs : [];
      service.configs = [...existing, ...serviceConfigs];
    }
  }

  if (Object.keys(topLevelConfigs).length > 0) {
    doc.configs = { ...(doc.configs as Record<string, unknown> | undefined), ...topLevelConfigs };
  }

  return [...writes.values()];
}
