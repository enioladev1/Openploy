import { describe, expect, it } from "vitest";
import { demuxDockerLogs } from "./logs";

function frame(stream: 1 | 2, text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  const header = Buffer.alloc(8);
  header[0] = stream;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

describe("demuxDockerLogs", () => {
  it("returns the lines of every frame, stdout and stderr alike", () => {
    const buffer = Buffer.concat([frame(1, "one\ntwo\n"), frame(2, "err\n"), frame(1, "three\n")]);
    expect(demuxDockerLogs(buffer)).toEqual(["one", "two", "err", "three"]);
  });

  it("joins a line split across frames of the same stream", () => {
    const buffer = Buffer.concat([frame(1, "hel"), frame(2, "other\n"), frame(1, "lo\n")]);
    expect(demuxDockerLogs(buffer)).toEqual(["other", "hello"]);
  });

  it("drops a trailing line that isn't finished yet", () => {
    expect(demuxDockerLogs(frame(1, "done\npartial"))).toEqual(["done"]);
  });

  it("stops at a truncated frame instead of reading past the buffer", () => {
    const whole = frame(1, "ok\n");
    const cut = frame(1, "never arrives\n").subarray(0, 12);
    expect(demuxDockerLogs(Buffer.concat([whole, cut]))).toEqual(["ok"]);
  });

  it("skips blank lines and handles empty input", () => {
    expect(demuxDockerLogs(frame(1, "a\n\n\nb\n"))).toEqual(["a", "b"]);
    expect(demuxDockerLogs(Buffer.alloc(0))).toEqual([]);
  });
});
