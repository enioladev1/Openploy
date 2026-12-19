import { beforeEach, describe, expect, it, vi } from "vitest";

interface FakeImage {
  Id: string;
  RepoTags: string[] | null;
  Created: number;
  Size: number;
  SharedSize?: number;
  Containers: number;
}

const NOW_SECONDS = 1_800_000_000;
const DAY = 86_400;

const state = {
  images: [] as FakeImage[],
  /** Image refs as they appear in Swarm service specs. */
  serviceImages: [] as string[],
  /** ref (name:tag or name:tag@digest) -> image ID, for getImage(ref).inspect(). */
  refToId: {} as Record<string, string>,
  removed: [] as string[],
  failRemoval: new Set<string>(),
  pruneContainersArgs: undefined as unknown,
};

vi.mock("./client", () => ({
  getDockerClient: () => ({
    df: vi.fn(async () => ({ Images: state.images.filter((i) => !state.removed.includes(i.Id)), Containers: [], Volumes: [], BuildCache: [] })),
    listServices: vi.fn(async () => state.serviceImages.map((Image) => ({ Spec: { TaskTemplate: { ContainerSpec: { Image } } } }))),
    getImage: (ref: string) => ({
      inspect: vi.fn(async () => {
        const id = state.refToId[ref];
        if (!id) throw new Error("no such image");
        return { Id: id };
      }),
      remove: vi.fn(async () => {
        if (state.failRemoval.has(ref)) throw new Error("conflict");
        // Removing by tag or by ID both remove that image.
        const image = state.images.find((i) => i.Id === ref || i.RepoTags?.includes(ref));
        if (image && !state.removed.includes(image.Id)) state.removed.push(image.Id);
      }),
    }),
    pruneContainers: vi.fn(async (args: unknown) => {
      state.pruneContainersArgs = args;
      return { SpaceReclaimed: 5, ContainersDeleted: ["a"] };
    }),
  }),
}));

const { pruneStoppedContainers, pruneUnusedImages } = await import("./disk-usage");

const image = (overrides: Partial<FakeImage> & { Id: string }): FakeImage => ({
  RepoTags: null,
  Created: NOW_SECONDS - 10 * DAY,
  Size: 100,
  Containers: 0,
  ...overrides,
});

describe("pruneUnusedImages", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_SECONDS * 1000);
    state.images = [];
    state.serviceImages = [];
    state.refToId = {};
    state.removed = [];
    state.failRemoval = new Set();
  });

  it("removes untagged images that nothing uses, and reports their size", async () => {
    state.images = [image({ Id: "sha256:dangling", Size: 300 })];

    const result = await pruneUnusedImages();

    expect(state.removed).toEqual(["sha256:dangling"]);
    expect(result).toEqual({ reclaimedBytes: 300, count: 1 });
  });

  it("leaves tagged images alone unless asked, then removes every tag", async () => {
    state.images = [image({ Id: "sha256:old", RepoTags: ["app-1:dep-1", "app-1:previous"] })];

    await pruneUnusedImages();
    expect(state.removed).toEqual([]);

    await pruneUnusedImages({ includeTagged: true });
    expect(state.removed).toEqual(["sha256:old"]);
  });

  it("never removes an image a service still points at, even with no container (a stopped service)", async () => {
    state.images = [
      image({ Id: "sha256:stopped-app", RepoTags: ["app-stopped:dep-9"] }),
      image({ Id: "sha256:old", RepoTags: ["app-other:dep-1"] }),
    ];
    // A service scaled to 0: spec still names its image, pinned by digest.
    state.serviceImages = ["app-stopped:dep-9@sha256:abc"];
    state.refToId = { "app-stopped:dep-9": "sha256:stopped-app" };

    await pruneUnusedImages({ includeTagged: true });

    expect(state.removed).toEqual(["sha256:old"]);
  });

  it("keeps the images an app can still be rolled back to, and removes other old versions", async () => {
    state.images = [
      image({ Id: "sha256:rollback-target", RepoTags: ["app-1:dep-2"] }),
      image({ Id: "sha256:too-old", RepoTags: ["app-1:dep-0"] }),
    ];

    await pruneUnusedImages({ includeTagged: true, keepTags: new Set(["app-1:dep-2"]) });

    expect(state.removed).toEqual(["sha256:too-old"]);
  });

  it("never removes an image that has a container, running or stopped", async () => {
    state.images = [image({ Id: "sha256:in-use", Containers: 2 }), image({ Id: "sha256:unknown", Containers: -1 })];

    await pruneUnusedImages({ includeTagged: true });

    expect(state.removed).toEqual([]);
  });

  it("skips images younger than the minimum age", async () => {
    state.images = [
      image({ Id: "sha256:fresh", Created: NOW_SECONDS - 600 }),
      image({ Id: "sha256:stale", Created: NOW_SECONDS - 2 * DAY }),
    ];

    await pruneUnusedImages({ minAgeSeconds: 3600 });

    expect(state.removed).toEqual(["sha256:stale"]);
  });

  it("keeps going when one image can't be removed", async () => {
    state.images = [image({ Id: "sha256:stuck" }), image({ Id: "sha256:free" })];
    state.failRemoval = new Set(["sha256:stuck"]);

    const result = await pruneUnusedImages();

    expect(state.removed).toEqual(["sha256:free"]);
    expect(result.count).toBe(1);
  });

  it("counts only an image's own layers when part of it is shared", async () => {
    state.images = [image({ Id: "sha256:shared", Size: 500, SharedSize: 400 })];

    const result = await pruneUnusedImages();

    expect(result.reclaimedBytes).toBe(100);
  });
});

describe("pruneStoppedContainers", () => {
  it("prunes everything stopped by default, or only containers older than the given age", async () => {
    await pruneStoppedContainers();
    expect(state.pruneContainersArgs).toEqual({});

    await pruneStoppedContainers({ olderThanSeconds: 3600 });
    expect(state.pruneContainersArgs).toEqual({ filters: { until: ["3600s"] } });
  });
});
