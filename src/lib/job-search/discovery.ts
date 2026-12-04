import "server-only";
import { z } from "zod";
import type { DiscoverySettings } from "./discovery-types";
import type { JobSearchConfig } from "./config";
import { credentialsFor, requestContext } from "./config";
import { searchPostings } from "./index";
import { fetchBoard } from "./careers";
import { JobSearchError } from "./errors";
import { foundPostingSchema, linkKey, postingKey, type FoundPosting, type SearchQuery } from "./search";
import { SOURCE_INFO } from "./sources";
import { collectSearchPages } from "@/lib/agent/search-pages";
import { careerSearchQuery, type CareerProfile } from "./career-match";

export type Coverage = { name: string; status: "ok" | "partial" | "failed"; count: number; message: string; checkedAt: string };
export const discoverySnapshotSchema = z.object({
  postings: foundPostingSchema.array(),
  coverage: z.array(z.object({ name: z.string(), status: z.enum(["ok", "partial", "failed"]), count: z.number().int().nonnegative(), message: z.string(), checkedAt: z.iso.datetime() })),
  at: z.iso.datetime(),
});
export type DiscoveryResult = { postings: FoundPosting[]; coverage: Coverage[] };
const normal = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Prefer direct postings; also compare facts because aggregator links differ. */
export function dedupeDiscovery(postings: FoundPosting[]): FoundPosting[] {
  const ids = new Set<string>(), links = new Set<string>(), facts = new Map<string, Set<string>>();
  return [...postings].sort((a, b) => Number(b.source === "CAREERS") - Number(a.source === "CAREERS")).filter(p => {
    const id = postingKey(p), link = linkKey(p.url);
    const fact = p.company && p.title && p.place ? [p.company, p.title, p.place].map(normal).join("|") : "";
    // Two different requisitions from the same source must remain distinct.
    const crossSource = fact && [...(facts.get(fact) ?? [])].some(source => source !== p.source);
    const seen = ids.has(id) || Boolean(link && links.has(link)) || crossSource;
    ids.add(id); if (link) links.add(link);
    if (fact) { const sources = facts.get(fact) ?? new Set<string>(); sources.add(p.source); facts.set(fact, sources); }
    return !seen;
  });
}

export async function discoverJobs(query: SearchQuery, settings: DiscoverySettings, config: JobSearchConfig, signal = new AbortController().signal, career?: CareerProfile): Promise<DiscoveryResult> {
  const postings: FoundPosting[] = [], coverage: Coverage[] = [];
  const collect = async (name: string, work: () => Promise<{ postings: FoundPosting[]; message: string }>) => {
    signal.throwIfAborted();
    try {
      const result = await work();
      postings.push(...result.postings);
      coverage.push({ name, status: result.message ? "partial" : "ok", count: result.postings.length, message: result.message, checkedAt: new Date().toISOString() });
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof JobSearchError)) throw error;
      coverage.push({ name, status: "failed", count: 0, message: error.message, checkedAt: new Date().toISOString() });
    }
  };
  for (const board of settings.boards) await collect(`${board.company} (${board.platform})`, async () => ({ postings: await fetchBoard(board, query, signal), message: "" }));
  for (const source of new Set(settings.sources)) await collect(SOURCE_INFO[source].name, async () => {
    const credentials = credentialsFor(config, source);
    const sourceQuery = career && settings.careerMatching !== false ? careerSearchQuery(query, career) : query;
    const result = await collectSearchPages(next => searchPostings(source, credentials, sourceQuery, next, { ...requestContext(source), signal }), signal, async () => {}, source === "FREEHIRE" ? 5 : 1);
    return { postings: result.postings, message: result.warning };
  });
  return { postings: dedupeDiscovery(postings), coverage };
}
