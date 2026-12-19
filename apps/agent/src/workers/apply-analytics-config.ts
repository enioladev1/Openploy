import { db } from "../db";
import { applyAnalyticsAccessLog } from "../traefik-acme";

/**
 * Brings Traefik's static config in line with the saved web analytics
 * setting. Reads the setting itself rather than carrying it in the job, so a
 * stale or repeated job can only ever apply what is saved now.
 */
export async function processApplyAnalyticsConfigJob(): Promise<void> {
  const settings = await db.query.platformSettings.findFirst();
  if (!settings) return;
  await applyAnalyticsAccessLog(settings.acmeEmail, settings.analyticsEnabled);
}
