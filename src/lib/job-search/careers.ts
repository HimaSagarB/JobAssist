import "server-only";
import { z } from "zod";
import type { JobSourceAdapter } from "./adapter";
import { companyBoardSchema, type CompanyBoard } from "./discovery-types";
import { requestJson } from "./http";
import { jobSearchError } from "./errors";
import { foundPostingSchema, POSTED_WITHIN, safeLink, type FoundPosting, type SearchQuery } from "./search";
import { countryName } from "./countries";
import { plainText } from "./text";

/** Only identifiers, never arbitrary user-provided hosts, reach these public APIs. */
export function boardUrl(input: CompanyBoard): URL {
  const { platform, board } = companyBoardSchema.parse(input);
  if (platform === "greenhouse") return new URL(`https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`);
  if (platform === "lever") return new URL(`https://api.lever.co/v0/postings/${board}?mode=json&limit=100&skip=0`);
  return new URL(`https://api.ashbyhq.com/posting-api/job-board/${board}`);
}

const text = z.string().nullish();
const greenhouseJob = z.object({ id: z.union([z.string(), z.number()]), title: z.string(), internal_job_id: z.number().nullable().optional(), location: z.object({ name: text }).optional(), absolute_url: z.string(), content: text });
const leverJob = z.object({ id: z.string(), text: z.string(), categories: z.object({ commitment: text, location: text, allLocations: z.array(z.string()).optional() }).optional(), descriptionPlain: text, description: text, lists: z.array(z.object({ text: z.string(), content: z.string() })).optional(), additionalPlain: text, hostedUrl: z.string(), workplaceType: text });
const ashbyJob = z.object({ employmentType: text, id: text, title: z.string(), location: text, secondaryLocations: z.array(z.object({ location: z.string() })).optional(), jobUrl: z.string(), descriptionPlain: text, descriptionHtml: text, publishedAt: text, isRemote: z.boolean().optional(), isListed: z.boolean().optional() });

export function parseBoard(input: CompanyBoard, response: unknown): FoundPosting[] {
  const common = { source: "CAREERS" as const, company: input.company, salary: "", postedAt: null, remote: null, complete: true, via: `${input.platform} · direct` };
  let postings: FoundPosting[];
  if (input.platform === "greenhouse") {
    const rows = z.object({ jobs: z.array(greenhouseJob) }).parse(response).jobs;
    postings = rows.filter(j => j.internal_job_id !== null).map(j => ({ ...common, externalId: `greenhouse:${input.board}:${j.id}`, title: j.title, place: j.location?.name ?? "", url: safeLink(j.absolute_url), description: plainText(plainText(j.content)), complete: Boolean(j.content) }));
  } else if (input.platform === "lever") {
    postings = z.array(leverJob).parse(response).map(j => ({ ...common, ...(j.categories?.commitment ? { employmentType: j.categories.commitment.slice(0, 100) } : {}), externalId: `lever:${input.board}:${j.id}`, title: j.text, place: j.categories?.allLocations?.join("; ") || j.categories?.location || "", remote: j.workplaceType === "remote" ? true : j.workplaceType === "on-site" ? false : null, url: safeLink(j.hostedUrl), description: [j.descriptionPlain || plainText(j.description), ...(j.lists ?? []).map(l => `${l.text}\n${plainText(l.content)}`), j.additionalPlain].filter(Boolean).join("\n\n") }));
  } else {
    postings = z.object({ jobs: z.array(ashbyJob) }).parse(response).jobs.filter(j => j.isListed !== false).map(j => ({ ...common, ...(j.employmentType ? { employmentType: j.employmentType.slice(0, 100) } : {}), externalId: `ashby:${input.board}:${j.id || j.jobUrl.split("/").pop()}`, title: j.title, place: [j.location, ...(j.secondaryLocations ?? []).map(l => l.location)].filter(Boolean).join("; "), remote: j.isRemote ?? null, url: safeLink(j.jobUrl), description: j.descriptionPlain || plainText(j.descriptionHtml), postedAt: j.publishedAt && Number.isFinite(Date.parse(j.publishedAt)) ? new Date(j.publishedAt).toISOString() : null }));
  }
  return postings.filter(j => j.url).map(j => foundPostingSchema.parse({ ...j, description: j.description.slice(0, 100_000), complete: j.complete && Boolean(j.description), place: j.place.slice(0, 300) }));
}

/** Conservative text filtering; remote is not treated as worldwide work eligibility. */
export function boardMatches(posting: FoundPosting, query: SearchQuery, now = Date.now()): boolean {
  const words = `${posting.title} ${posting.description}`.toLowerCase();
  if (!query.keywords.toLowerCase().split(/\s+/).filter(Boolean).every(word => words.includes(word))) return false;
  const location = posting.place.toLowerCase();
  if (query.place && !location.includes(query.place.toLowerCase())) return false;
  if (query.country && !location.includes(countryName(query.country).toLowerCase()) && !new RegExp(`\\b${query.country}\\b`, "i").test(location)) return false;
  if (query.remoteOnly && posting.remote !== true) return false;
  const days = POSTED_WITHIN.find(p => p.value === query.postedWithin)?.days;
  return !days || (posting.postedAt !== null && Date.parse(posting.postedAt) >= now - days * 86_400_000);
}

export async function fetchBoard(board: CompanyBoard, query: SearchQuery, signal?: AbortSignal): Promise<FoundPosting[]> {
  const url = boardUrl(board);
  const postings: FoundPosting[] = [];
  // Lever's public feed is paginated. A full final page at the budget is an error,
  // never presented as complete coverage.
  for (let page = 0; page < 20; page++) {
    signal?.throwIfAborted();
    if (board.platform === "lever") url.searchParams.set("skip", String(page * 100));
    const response = await requestJson("CAREERS", url, { signal });
    let parsed: FoundPosting[];
    try { parsed = parseBoard(board, response); }
    catch { throw jobSearchError("changed", "CAREERS"); }
    postings.push(...parsed.filter(p => boardMatches(p, query)));
    if (board.platform !== "lever" || (Array.isArray(response) && response.length < 100)) return postings;
  }
  throw jobSearchError("unavailable", "CAREERS", { detail: "Lever board exceeded the 2,000-posting safety budget" });
}

export const careers: JobSourceAdapter<"CAREERS"> = {
  source: "CAREERS",
  async search(query, credentials, next, context) {
    if (next) return { postings: [], next: null };
    const postings: FoundPosting[] = [];
    for (const board of credentials.boards) postings.push(...await fetchBoard(board, query, context?.signal));
    return { postings, next: null };
  },
  async details() { return null; },
  async test(credentials, context) {
    if (!credentials.boards.length) throw jobSearchError("unavailable", "CAREERS");
    await requestJson("CAREERS", boardUrl(credentials.boards[0]), { signal: context?.signal });
  },
};
