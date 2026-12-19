import { beforeEach, describe, expect, it, vi } from "vitest";

const state = { runState: "running", reason: null as string | null, lines: [] as string[], tails: 0, watches: 0 };

vi.mock("@openploy/docker", () => ({
  waitForServiceRunState: vi.fn(async () => state.runState),
  getServiceFailureReason: vi.fn(async () => state.reason),
  getServiceRunningSince: vi.fn(async () => null),
}));
vi.mock("@openploy/shared", () => ({ JOB_CHECK_SERVICE_RUN_STATE: "check-service-run-state" }));
vi.mock("@openploy/queue", () => ({
  enqueueJob: vi.fn(async () => {
    state.watches += 1;
  }),
}));
vi.mock("./log-writer", () => ({
  createLogWriter: vi.fn(() => ({
    write: vi.fn(async (stream: string, line: string) => {
      state.lines.push(`${stream}: ${line}`);
    }),
  })),
}));
vi.mock("./runtime-logs", () => ({
  startRuntimeLogTail: vi.fn(() => {
    state.tails += 1;
  }),
}));

const { finalizeServiceRunState } = await import("./service-lifecycle");

describe("finalizeServiceRunState", () => {
  beforeEach(() => {
    state.runState = "running";
    state.reason = null;
    state.lines = [];
    state.tails = 0;
    state.watches = 0;
  });

  it("says nothing extra when the app is running", async () => {
    expect(await finalizeServiceRunState("app-1", "svc", "dep", (l) => l)).toBe("running");
    expect(state.lines).toEqual([]);
  });

  it("explains in the deployment log why a crashed app shows as failed, and points to the container logs", async () => {
    state.runState = "failed";
    state.reason = "task: non-zero exit (1)";

    expect(await finalizeServiceRunState("app-1", "svc", "dep", (l) => l)).toBe("failed");

    expect(state.lines).toHaveLength(1);
    expect(state.lines[0]).toMatch(/^build: Deployed, but the app did not start/);
    expect(state.lines[0]).toContain("task: non-zero exit (1)");
    expect(state.lines[0]).toContain("Container logs");
    // Its own output is still tailed so the Container logs tab has something to show.
    expect(state.tails).toBe(1);
  });

  it("still explains the failure when Docker gave no reason", async () => {
    state.runState = "failed";
    await finalizeServiceRunState("app-1", "svc", "dep", (l) => l);
    expect(state.lines[0]).toContain("container stopped with an error and Docker");
  });

  it("keeps the existing 'still starting' note and re-check for a slow container", async () => {
    state.runState = "pending";
    await finalizeServiceRunState("app-1", "svc", "dep", (l) => l);
    expect(state.lines[0]).toContain("hasn't reported running yet");
    expect(state.watches).toBe(1);
  });
});
