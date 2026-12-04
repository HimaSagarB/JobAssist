"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { action, ActionError } from "@/lib/action";
import { discoverySettingsSchema } from "@/lib/job-search/discovery-types";
import { searchQuerySchema } from "@/lib/job-search/search";
import { loadSettings, saveSettings } from "@/lib/settings-data";
import { loadJobSearchConfig } from "@/lib/job-search/config";
import { discoverJobs } from "@/lib/job-search/discovery";
import { prisma } from "@/lib/prisma";
import { loadProfile } from "@/lib/profile-data";
import { careerProfile } from "@/lib/job-search/career-match";

export const saveDiscovery = action(z.object({ settings: discoverySettingsSchema, query: searchQuerySchema }), async ({ settings, query }) => {
  if (!query.keywords || !query.country) throw new ActionError("Choose a role or skill and a country first.");
  if (!settings.sources.length && !settings.boards.length) throw new ActionError("Select a source or add a company board.");
  await saveSettings({ discovery: settings, agentQuery: query });
  revalidatePath("/discover");
  return null;
});

export const refreshDiscovery = action(z.object({}), async () => {
  const settings = await loadSettings();
  if (!settings.agentQuery.keywords || !settings.agentQuery.country) throw new ActionError("Save your search preferences first.");
  const career = settings.discovery.careerMatching !== false ? careerProfile(await loadProfile()) : undefined;
  const result = await discoverJobs(settings.agentQuery, settings.discovery, await loadJobSearchConfig(), undefined, career);
  // Keep raw results: profile edits can reveal newly suitable jobs without
  // another provider request. Apply current filters when displaying the feed.
  // Keep only the latest snapshot. Never replace a usable feed on total failure.
  if (result.coverage.some(c => c.status !== "failed")) {
    const value = JSON.stringify({ ...result, at: new Date().toISOString() });
    await prisma.setting.upsert({ where: { key: "discoverySnapshot" }, create: { key: "discoverySnapshot", value }, update: { value } });
  }
  revalidatePath("/discover");
  return result;
});
