import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/env", () => ({ env: { JOBASSIST_SECRET: "a".repeat(32) } }));
vi.mock("./index", () => ({ searchPostings: vi.fn() }));
vi.mock("./careers", () => ({ fetchBoard: vi.fn() }));
import { dedupeDiscovery, discoverJobs } from "./discovery";
import { searchPostings } from "./index";
import { fetchBoard } from "./careers";
import { resolveJobSearchConfig } from "./config";
import { EMPTY_QUERY, type FoundPosting } from "./search";
import { JobSearchError } from "./errors";
const p: FoundPosting = { source: "FREEHIRE", externalId: "1", title: "Engineer", company: "Example", place: "India", remote: null, postedAt: null, salary: "", url: "https://example.com/1", description: "Python", complete: true, via: "" };
const config = resolveJobSearchConfig({ jobSource: null, jsearchHost: "openwebninja", jsearchKeyEnc: null, adzunaKeyEnc: null, adzunaAppId: null, arbeitsagenturAcceptedAt: null }, {});
afterEach(() => vi.clearAllMocks());
describe("combined discovery", () => {
  it("passes adaptive retrieval keywords to providers without rewriting the saved query", async () => {
    vi.mocked(searchPostings).mockResolvedValue({ postings: [], next: null });
    const query = { ...EMPTY_QUERY, keywords: "software" };
    const settings = { enabled: true, sources: ["FREEHIRE" as const], boards: [] };
    await discoverJobs(query, settings, config, undefined, { months: 0, skills: [], review: [] });
    expect(vi.mocked(searchPostings).mock.calls[0][2].keywords).toBe("software entry level");
    await discoverJobs(query, settings, config, undefined, { months: 18, skills: [], review: [] });
    expect(vi.mocked(searchPostings).mock.calls[1][2].keywords).toBe("software");
    expect(query.keywords).toBe("software");
  });
  it("prefers the employer link for duplicates with different provider links", () => {
    expect(dedupeDiscovery([p, { ...p, source: "CAREERS", url: "https://careers.example/1" }])).toMatchObject([{ source: "CAREERS" }]);
  });
  it("keeps distinct same-source requisitions, and jobs in different locations", () => {
    expect(dedupeDiscovery([p, { ...p, externalId: "2", url: "https://example.com/2" }, { ...p, source: "CAREERS", place: "Germany", url: "https://example.com/3" }])).toHaveLength(3);
  });
  it("retains successful sources when another source has missing credentials", async () => {
    vi.mocked(searchPostings).mockResolvedValue({ postings: [p], next: null });
    const result = await discoverJobs(EMPTY_QUERY, { enabled: true, sources: ["FREEHIRE", "JSEARCH"], boards: [] }, config);
    expect(result.postings).toEqual([p]); expect(result.coverage.map(c => c.status)).toEqual(["ok", "failed"]);
    expect(searchPostings).toHaveBeenCalledTimes(1);
  });
  it("isolates board failures and labels truncated provider results", async () => {
    vi.mocked(fetchBoard).mockRejectedValue(new JobSearchError("unavailable", "Board unavailable"));
    vi.mocked(searchPostings).mockResolvedValue({ postings: [p], next: "next" });
    const result = await discoverJobs(EMPTY_QUERY, { enabled: true, sources: ["FREEHIRE"], boards: [{ company: "Example", platform: "greenhouse", board: "example" }] }, config);
    expect(result.coverage.map(c => c.status)).toEqual(["failed", "partial"]); expect(result.postings).toEqual([p]);
  });
  it("honours cancellation before sending any requests", async () => {
    const controller = new AbortController(); controller.abort();
    await expect(discoverJobs(EMPTY_QUERY, { enabled: true, sources: ["FREEHIRE"], boards: [] }, config, controller.signal)).rejects.toThrow();
    expect(searchPostings).not.toHaveBeenCalled();
  });
});
