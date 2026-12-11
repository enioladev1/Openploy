import { describe, expect, it } from "vitest";
import { composeFilesMountPath, materializeComposeFiles, normalizeComposeFilePath } from "./files";
import { parseComposeYaml } from "./parse";
import { validateComposeSafety } from "./validate";

const options = {
  configNamePrefix: "stack-abc",
  configFilePath: (key: string) => `/stacks/abc/files/${key}`,
};

describe("normalizeComposeFilePath", () => {
  it("strips leading slashes and trailing slashes", () => {
    expect(normalizeComposeFilePath("/volumes/db/roles.sql")).toBe("volumes/db/roles.sql");
    expect(normalizeComposeFilePath("volumes/functions/")).toBe("volumes/functions");
  });

  it("rejects paths that climb out of the files directory", () => {
    expect(normalizeComposeFilePath("../etc/passwd")).toBeNull();
    expect(normalizeComposeFilePath("volumes/../../etc")).toBeNull();
    expect(normalizeComposeFilePath("")).toBeNull();
    expect(normalizeComposeFilePath("/")).toBeNull();
  });
});

describe("composeFilesMountPath", () => {
  it("only recognizes ../files/ sources", () => {
    expect(composeFilesMountPath("../files/volumes/db/data")).toBe("volumes/db/data");
    expect(composeFilesMountPath("./files/x")).toBeNull();
    expect(composeFilesMountPath("/var/run/docker.sock")).toBeNull();
    expect(composeFilesMountPath("../files/../../../etc")).toBeNull();
  });
});

describe("materializeComposeFiles", () => {
  it("turns a stored-file mount into a hashed Swarm config", () => {
    const doc = parseComposeYaml(`
services:
  db:
    image: postgres
    volumes:
      - ../files/volumes/db/roles.sql:/docker-entrypoint-initdb.d/99-roles.sql:Z
      - db-config:/etc/postgresql-custom
volumes:
  db-config:
`);
    const writes = materializeComposeFiles(doc, [{ path: "/volumes/db/roles.sql", content: "SELECT 1;" }], options);

    expect(doc.services!.db!.volumes).toEqual(["db-config:/etc/postgresql-custom"]);
    const configs = doc.services!.db!.configs as Array<{ source: string; target: string }>;
    expect(configs).toHaveLength(1);
    expect(configs[0]!.target).toBe("/docker-entrypoint-initdb.d/99-roles.sql");

    const topLevel = doc.configs as Record<string, { name: string; file: string }>;
    const config = topLevel[configs[0]!.source]!;
    expect(config.name).toMatch(/^stack-abc-[0-9a-f]{12}$/);
    expect(config.file).toBe(`/stacks/abc/files/${configs[0]!.source}`);
    expect(writes).toEqual([{ filePath: config.file, content: "SELECT 1;" }]);
  });

  it("changes the config name when the content changes, and keeps it when it doesn't", () => {
    const yaml = `
services:
  gw:
    image: envoy
    volumes:
      - ../files/envoy.yaml:/etc/envoy/envoy.yaml:ro
`;
    const nameOf = (content: string) => {
      const doc = parseComposeYaml(yaml);
      materializeComposeFiles(doc, [{ path: "envoy.yaml", content }], options);
      return Object.values(doc.configs as Record<string, { name: string }>)[0]!.name;
    };
    expect(nameOf("a")).toBe(nameOf("a"));
    expect(nameOf("a")).not.toBe(nameOf("b"));
  });

  it("turns a directory mount with no stored files into a named volume, shared across services", () => {
    const doc = parseComposeYaml(`
services:
  storage:
    image: storage
    volumes:
      - ../files/volumes/storage:/var/lib/storage:z
  imgproxy:
    image: imgproxy
    volumes:
      - ../files/volumes/storage:/var/lib/storage:z
`);
    const writes = materializeComposeFiles(doc, [], options);
    expect(writes).toEqual([]);
    expect(doc.services!.storage!.volumes).toEqual(["files_volumes_storage:/var/lib/storage"]);
    expect(doc.services!.imgproxy!.volumes).toEqual(["files_volumes_storage:/var/lib/storage"]);
    expect(doc.volumes).toHaveProperty("files_volumes_storage");
    expect(doc.configs).toBeUndefined();
  });

  it("seeds a writable directory mount with its stored files on top of a named volume", () => {
    const doc = parseComposeYaml(`
services:
  functions:
    image: edge-runtime
    volumes:
      - ../files/volumes/functions:/home/deno/functions:z
`);
    materializeComposeFiles(
      doc,
      [
        { path: "volumes/functions/main/index.ts", content: "main" },
        { path: "volumes/functions/hello/index.ts", content: "hello" },
        { path: "volumes/other.txt", content: "unrelated" },
      ],
      options,
    );
    const service = doc.services!.functions!;
    expect(service.volumes).toEqual(["files_volumes_functions:/home/deno/functions"]);
    expect((service.configs as Array<{ target: string }>).map((c) => c.target)).toEqual([
      "/home/deno/functions/hello/index.ts",
      "/home/deno/functions/main/index.ts",
    ]);
    expect(Object.keys(doc.configs as object)).toHaveLength(2);
  });

  it("mounts only the stored files for a read-only directory mount", () => {
    const doc = parseComposeYaml(`
services:
  studio:
    image: studio
    volumes:
      - ../files/volumes/functions:/app/edge-functions:ro,z
`);
    materializeComposeFiles(doc, [{ path: "volumes/functions/main/index.ts", content: "main" }], options);
    expect(doc.services!.studio!.volumes).toBeUndefined();
    expect(doc.services!.studio!.configs).toEqual([
      expect.objectContaining({ target: "/app/edge-functions/main/index.ts" }),
    ]);
  });

  it("handles long-syntax bind mounts and leaves other volumes alone", () => {
    const doc = parseComposeYaml(`
services:
  app:
    image: app
    volumes:
      - type: bind
        source: ../files/app.conf
        target: /etc/app.conf
        read_only: true
      - type: volume
        source: data
        target: /data
volumes:
  data:
`);
    materializeComposeFiles(doc, [{ path: "app.conf", content: "x=1" }], options);
    expect(doc.services!.app!.volumes).toEqual([{ type: "volume", source: "data", target: "/data" }]);
    expect(doc.services!.app!.configs).toEqual([expect.objectContaining({ target: "/etc/app.conf" })]);
  });

  it("leaves no host bind mount behind for the validator to find", () => {
    const doc = parseComposeYaml(`
services:
  db:
    image: postgres
    volumes:
      - ../files/volumes/db/data:/var/lib/postgresql/data:Z
      - ../files/volumes/db/jwt.sql:/docker-entrypoint-initdb.d/99-jwt.sql:Z
`);
    expect(validateComposeSafety(doc).valid).toBe(false);
    expect(validateComposeSafety(doc, { allowComposeFileMounts: true }).valid).toBe(true);

    materializeComposeFiles(doc, [{ path: "volumes/db/jwt.sql", content: "--" }], options);
    const { configs: _configs, ...withoutConfigs } = doc;
    expect(validateComposeSafety(withoutConfigs).valid).toBe(true);
  });
});

describe("validateComposeSafety with allowComposeFileMounts", () => {
  it("still rejects real host paths and traversal out of ../files/", () => {
    const doc = parseComposeYaml(`
services:
  app:
    image: app
    volumes:
      - ../files/../../etc:/host-etc
      - /var/run/docker.sock:/var/run/docker.sock
`);
    const result = validateComposeSafety(doc, { allowComposeFileMounts: true });
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(2);
  });

  it("still rejects a user-authored top-level configs block", () => {
    const doc = parseComposeYaml(`
services:
  app:
    image: app
configs:
  leak:
    file: /run/secrets/master_key
`);
    expect(validateComposeSafety(doc, { allowComposeFileMounts: true }).valid).toBe(false);
  });
});
