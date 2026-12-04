import type { Metadata } from "next";
import { loadSettings } from "@/lib/settings-data";
import { prisma } from "@/lib/prisma";
import { postingKey, type FoundPosting } from "@/lib/job-search/search";
import { discoverySnapshotSchema, type Coverage } from "@/lib/job-search/discovery";
import { postingStates } from "@/lib/postings";
import { COUNTRIES } from "@/lib/job-search/countries";
import { DiscoveryScreen } from "./screen";
import { careerProfile, rankCareerPostings } from "@/lib/job-search/career-match";
import { loadProfile } from "@/lib/profile-data";
import { planDecision } from "@/lib/search-plan";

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
  const profile = careerProfile(await loadProfile());
  const planned = postings.filter(p => planDecision(settings.searchPlan, p).eligible);
  const ranked = settings.discovery.careerMatching !== false ? rankCareerPostings(planned, profile) : planned.map(posting => ({ posting, match: null }));
  const states = await postingStates(ranked.map(p => p.posting));
  return <DiscoveryScreen settings={settings.discovery} query={settings.agentQuery} countries={COUNTRIES} coverage={coverage} at={at} today={new Date().toISOString()} career={{ months: profile.months, skills: profile.skills.length, excluded: planned.length - ranked.length, review: profile.review }} postings={ranked.map(({ posting, match }) => ({ ...posting, state: { ...states.get(postingKey(posting))!, ...(match ? { score: match.fit } : {}) } }))} />;
}
