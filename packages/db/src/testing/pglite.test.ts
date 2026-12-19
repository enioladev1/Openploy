import { describe, expect, it } from "vitest";
import { createTestDb } from "./pglite";
import { analyticsHourly, environments, platformSettings } from "../schema/index";

describe("createTestDb", () => {
  it("applies every migration to a real Postgres", async () => {
    const db = await createTestDb();
    const [settings] = await db.insert(platformSettings).values({}).returning();
    expect(settings).toMatchObject({ analyticsEnabled: false, analyticsRetentionDays: 90, analyticsLogCursor: null });
    expect(await db.select().from(environments)).toEqual([]);
    expect(await db.select().from(analyticsHourly)).toEqual([]);
  }, 60_000);
});
