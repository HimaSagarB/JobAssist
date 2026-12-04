import type { Metadata } from "next";
import { loadSettings } from "@/lib/settings-data";
import { prisma } from "@/lib/prisma";
import { postingKey, type FoundPosting } from "@/lib/job-search/search";
import { discoverySnapshotSchema, type Coverage } from "@/lib/job-search/discovery";
import { postingStates } from "@/lib/postings";
import { COUNTRIES } from "@/lib/job-search/countries";
import { DiscoveryScreen } from "./screen";

export const metadata: Metadata = { title: "Combined job feed" };
export default async function DiscoveryPage() {
  const [settings, snapshot] = await Promise.all([loadSettings(), prisma.setting.findUnique({ where: { key: "discoverySnapshot" } })]);
  let postings: FoundPosting[] = [], coverage: Coverage[] = [], at: string | null = null;
  if (snapshot) {
    try {
      const data = discoverySnapshotSchema.parse(JSON.parse(snapshot.value));
      postings = data.postings;
      coverage = data.coverage;
      at = data.at;
    } catch { /* An obsolete snapshot is refreshed on demand. */ }
  }
  const states = await postingStates(postings);
  return <DiscoveryScreen settings={settings.discovery} query={settings.agentQuery} countries={COUNTRIES} coverage={coverage} at={at} today={new Date().toISOString()} postings={postings.map(p => ({ ...p, state: states.get(postingKey(p))! }))} />;
}
