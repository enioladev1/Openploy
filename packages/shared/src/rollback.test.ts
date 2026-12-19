import { describe, expect, it } from "vitest";
import {
  envSnapshotSchema,
  isServiceImageTag,
  rollbackDeploymentInputSchema,
  rollbackRetentionInputSchema,
  selectRollbackTargets,
} from "./rollback";

const SERVICE = "018e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d";
const NOW = new Date("2026-06-20T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);

function deployment(id: string, imageTag: string | null, ageDays: number, status = "success") {
  return { id, status, imageTag, createdAt: daysAgo(ageDays), finishedAt: daysAgo(ageDays) };
}

describe("selectRollbackTargets", () => {
  const options = { currentImageTag: "img-5", keepVersions: 3, keepDays: 14, now: NOW };

  it("returns the newest earlier versions, newest first, without the running one", () => {
    const rows = [
      deployment("d1", "img-1", 6),
      deployment("d2", "img-2", 5),
      deployment("d3", "img-3", 4),
      deployment("d4", "img-4", 3),
      deployment("d5", "img-5", 1),
    ];
    expect(selectRollbackTargets(rows, options).map((row) => row.id)).toEqual(["d4", "d3", "d2"]);
  });

  it("ignores failed, canceled and image-less deployments", () => {
    const rows = [
      deployment("d1", "img-1", 6),
      deployment("d2", "img-2", 5, "failed"),
      deployment("d3", null, 4),
      deployment("d4", "img-4", 3, "canceled"),
    ];
    expect(selectRollbackTargets(rows, options).map((row) => row.id)).toEqual(["d1"]);
  });

  it("drops versions older than the day limit", () => {
    const rows = [deployment("d1", "img-1", 20), deployment("d2", "img-2", 13)];
    expect(selectRollbackTargets(rows, options).map((row) => row.id)).toEqual(["d2"]);
  });

  it("counts one image once, so a rollback does not use up two slots", () => {
    // d6 rolled back to img-2, then a newer deploy went out: img-2 appears twice.
    const rows = [
      deployment("d2", "img-2", 8),
      deployment("d3", "img-3", 7),
      deployment("d6", "img-2", 2),
    ];
    const ids = selectRollbackTargets(rows, options).map((row) => row.id);
    expect(ids).toEqual(["d6", "d3"]);
  });

  it("offers nothing when the running image is the only one", () => {
    expect(selectRollbackTargets([deployment("d5", "img-5", 1)], options)).toEqual([]);
  });

  it("offers nothing when the version limit is 0", () => {
    expect(selectRollbackTargets([deployment("d1", "img-1", 1)], { ...options, keepVersions: 0 })).toEqual([]);
  });

  it("falls back to createdAt when a deployment never finished", () => {
    const row = { id: "d1", status: "success", imageTag: "img-1", createdAt: daysAgo(2), finishedAt: null };
    expect(selectRollbackTargets([row], options)).toHaveLength(1);
  });
});

describe("isServiceImageTag", () => {
  const deploymentId = "118e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d";

  it("accepts an image built for this service", () => {
    expect(isServiceImageTag(SERVICE, `127.0.0.1:5000/app-${SERVICE}:${deploymentId}`)).toBe(true);
    expect(isServiceImageTag(SERVICE, `registry.example.com/team/app-${SERVICE}:${deploymentId}`)).toBe(true);
  });

  it("rejects another service's image, a plain tag, or something that only looks similar", () => {
    const other = "218e5a3e-2b6b-7c3e-8b3a-2f7f3a8b9c1d";
    expect(isServiceImageTag(SERVICE, `127.0.0.1:5000/app-${other}:${deploymentId}`)).toBe(false);
    expect(isServiceImageTag(SERVICE, "nginx:latest")).toBe(false);
    expect(isServiceImageTag(SERVICE, `127.0.0.1:5000/app-${SERVICE}:latest`)).toBe(false);
    expect(isServiceImageTag(SERVICE, `127.0.0.1:5000/app-${SERVICE}:${deploymentId} --privileged`)).toBe(false);
    expect(isServiceImageTag(SERVICE, `evil;/app-${SERVICE}:${deploymentId}`)).toBe(false);
  });

  it("rejects a service id that is not a uuid, so it can't act as a pattern", () => {
    expect(isServiceImageTag(".*", `127.0.0.1:5000/app-x:${deploymentId}`)).toBe(false);
  });
});

describe("input schemas", () => {
  it("keeps retention within safe bounds", () => {
    expect(rollbackRetentionInputSchema.safeParse({ keepVersions: 3, keepDays: 14 }).success).toBe(true);
    expect(rollbackRetentionInputSchema.safeParse({ keepVersions: 0, keepDays: 1 }).success).toBe(true);
    expect(rollbackRetentionInputSchema.safeParse({ keepVersions: 11, keepDays: 14 }).success).toBe(false);
    expect(rollbackRetentionInputSchema.safeParse({ keepVersions: -1, keepDays: 14 }).success).toBe(false);
    expect(rollbackRetentionInputSchema.safeParse({ keepVersions: 3, keepDays: 0 }).success).toBe(false);
    expect(rollbackRetentionInputSchema.safeParse({ keepVersions: 3, keepDays: 91 }).success).toBe(false);
    expect(rollbackRetentionInputSchema.safeParse({ keepVersions: 2.5, keepDays: 14 }).success).toBe(false);
  });

  it("requires uuids for a rollback request", () => {
    const ok = { serviceId: SERVICE, deploymentId: SERVICE, idempotencyKey: SERVICE };
    expect(rollbackDeploymentInputSchema.safeParse(ok).success).toBe(true);
    expect(rollbackDeploymentInputSchema.safeParse({ ...ok, deploymentId: "latest" }).success).toBe(false);
  });

  it("only accepts well-formed env snapshots", () => {
    const entry = { key: "API_URL", isSecret: false, valueEncrypted: "{}", referencesServiceId: null, referencesField: null };
    expect(envSnapshotSchema.safeParse([entry]).success).toBe(true);
    expect(envSnapshotSchema.safeParse([{ ...entry, referencesField: "root_password" }]).success).toBe(false);
    expect(envSnapshotSchema.safeParse({}).success).toBe(false);
  });
});
