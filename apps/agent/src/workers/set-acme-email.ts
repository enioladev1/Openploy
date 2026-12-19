import type { SetAcmeEmailJob } from "@openploy/shared";
import { db } from "../db";
import { setAcmeEmail } from "../traefik-acme";

export async function processSetAcmeEmailJob(job: SetAcmeEmailJob): Promise<void> {
  const settings = await db.query.platformSettings.findFirst();
  await setAcmeEmail(job.email, { accessLog: settings?.analyticsEnabled ?? false });
}
