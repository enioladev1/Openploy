import { PassThrough } from "node:stream";
import { getDockerClient } from "./client";
import { getRunningContainerId } from "./services";

export type ServiceLogLine = { stream: "stdout" | "stderr"; line: string };
export type ServiceLogHandler = (entry: ServiceLogLine) => void;

function lineBuffer(streamName: "stdout" | "stderr", onLine: ServiceLogHandler) {
  const passthrough = new PassThrough();
  let buffered = "";
  passthrough.on("data", (chunk: Buffer) => {
    buffered += chunk.toString("utf8");
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) {
      if (line.length > 0) onLine({ stream: streamName, line });
    }
  });
  return passthrough;
}

export interface LogStreamHandle {
  /** The container this stream is attached to. */
  containerId: string;
  stop: () => void;
}

/**
 * Tails the specific container currently backing a Swarm service - not
 * `service.logs()`, which aggregates every task ever run under the service
 * name and mixes an old container's shutdown output with a new one's startup
 * output during a rolling update. Docker multiplexes stdout/stderr into a
 * single byte stream with an 8-byte frame header per chunk; dockerode's
 * modem.demuxStream splits that back into two real streams for us.
 *
 * Returns null when the service has no running container yet (still being
 * scheduled, pulling its image, or between crash restarts) - a normal state
 * for callers to wait out, not an error. onEnd fires once when Docker closes
 * the stream, i.e. the container stopped; a caller that wants to follow the
 * service across restarts re-attaches from there.
 */
export async function streamServiceLogs(
  serviceName: string,
  onLine: ServiceLogHandler,
  /** since: unix seconds, or a function of the container found - so a caller can resume a container it already showed but start a new one from 0. */
  options: { since?: number | ((containerId: string) => number); onEnd?: () => void } = {},
): Promise<LogStreamHandle | null> {
  const docker = getDockerClient();
  const containerId = await getRunningContainerId(serviceName);
  if (!containerId) return null;

  const container = docker.getContainer(containerId);
  const rawStream = await container.logs({
    follow: true,
    stdout: true,
    stderr: true,
    timestamps: false,
    since: typeof options.since === "function" ? options.since(containerId) : (options.since ?? 0),
  });

  const stdout = lineBuffer("stdout", onLine);
  const stderr = lineBuffer("stderr", onLine);
  docker.modem.demuxStream(rawStream as never, stdout, stderr);

  const events = rawStream as unknown as { once: (event: string, listener: () => void) => void; destroy: () => void };
  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    options.onEnd?.();
  };
  events.once("end", finish);
  events.once("close", finish);
  events.once("error", finish);

  return {
    containerId,
    stop: () => {
      ended = true; // a deliberate stop is not the container going away
      events.destroy();
    },
  };
}

export interface TimestampedLogLine {
  /** Docker's own RFC 3339 timestamp for the line (nanosecond precision), as text so ordering is a plain string comparison. */
  timestamp: string;
  line: string;
}

/**
 * Splits Docker's multiplexed log bytes (an 8-byte header per frame: stream
 * type, three zero bytes, then the payload length) back into text lines.
 * stdout and stderr are kept apart so a line split across frames is never
 * glued to the other stream's output. A trailing partial line is dropped: it
 * isn't finished yet and will be complete next time.
 */
export function demuxDockerLogs(buffer: Buffer): string[] {
  const lines: string[] = [];
  const pending = new Map<number, string>();
  let offset = 0;

  while (offset + 8 <= buffer.length) {
    const stream = buffer[offset]!;
    const size = buffer.readUInt32BE(offset + 4);
    const end = offset + 8 + size;
    if (end > buffer.length) break;

    const text = (pending.get(stream) ?? "") + buffer.toString("utf8", offset + 8, end);
    const parts = text.split("\n");
    pending.set(stream, parts.pop() ?? "");
    for (const part of parts) {
      if (part.length > 0) lines.push(part);
    }
    offset = end;
  }
  return lines;
}

/**
 * Reads what the container currently backing a service logged since `since`
 * (unix seconds), without following. For a periodic reader that keeps its own
 * cursor - see apps/agent's process-analytics-logs. Returns null when the
 * service has no running container.
 *
 * Lines carry Docker's timestamp so the caller can resume exactly where it
 * stopped: `since` only has one-second resolution, so a caller re-reads the
 * boundary second and skips lines at or before its cursor.
 */
export async function readServiceLogsSince(
  serviceName: string,
  since: number,
): Promise<TimestampedLogLine[] | null> {
  const containerId = await getRunningContainerId(serviceName);
  if (!containerId) return null;

  const raw = (await getDockerClient().getContainer(containerId).logs({
    follow: false,
    stdout: true,
    stderr: true,
    timestamps: true,
    since,
  })) as unknown as Buffer;

  const result: TimestampedLogLine[] = [];
  for (const entry of demuxDockerLogs(Buffer.isBuffer(raw) ? raw : Buffer.from(raw))) {
    const space = entry.indexOf(" ");
    if (space <= 0) continue;
    result.push({ timestamp: entry.slice(0, space), line: entry.slice(space + 1) });
  }
  return result;
}
