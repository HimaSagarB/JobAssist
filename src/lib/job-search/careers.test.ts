import { afterEach, describe, expect, it, vi } from "vitest";
import { boardMatches, boardUrl, fetchBoard, parseBoard } from "./careers";
import { EMPTY_QUERY } from "./search";
import type { CompanyBoard } from "./discovery-types";
import { companyBoardFromInput } from "./discovery-types";
const board: CompanyBoard = { company: "Example", platform: "greenhouse", board: "example" };
const response = { jobs: [{ id: 1, internal_job_id: 10, title: "Backend engineer", absolute_url: "https://example.com/jobs/1", location: { name: "Bengaluru, India" }, content: "&lt;p&gt;Python &amp; SQL&lt;/p&gt;", updated_at: "2026-12-01" }] };
afterEach(() => vi.unstubAllGlobals());
describe("public company boards", () => {
  it("detects supported careers URLs and rejects arbitrary hosts", () => {
    expect(companyBoardFromInput("Example", "lever", "https://job-boards.greenhouse.io/example/jobs/123")).toEqual(board);
    expect(() => companyBoardFromInput("Example", "lever", "https://localhost/example")).toThrow();
    expect(() => companyBoardFromInput("Example", "lever", "https://jobs.lever.co.evil.com/example")).toThrow();
  });
  it("restricts hosts and rejects paths or injected board identifiers", () => {
    expect(boardUrl(board).hostname).toBe("boards-api.greenhouse.io");
    for (const id of ["../private", "https://localhost", "x?evil=1", "x#fragment"]) expect(() => boardUrl({ ...board, board: id })).toThrow();
  });
  it("reads Greenhouse HTML and never claims updated_at is the posting date", () => {
    const [posting] = parseBoard(board, response);
    expect(posting).toMatchObject({ source: "CAREERS", externalId: "greenhouse:example:1", description: "Python & SQL", postedAt: null });
    expect(parseBoard(board, { jobs: [{ ...response.jobs[0], internal_job_id: null }] })).toEqual([]);
    expect(() => parseBoard(board, { missing: [] })).toThrow();
  });
  it("includes Lever lists and additional content", () => {
    const [p] = parseBoard({ ...board, platform: "lever" }, [{ id: "a", text: "Engineer", hostedUrl: "https://jobs.lever.co/example/a", descriptionPlain: "Intro", lists: [{ text: "Requirements", content: "<li>Python</li>" }], additionalPlain: "Equal opportunity", workplaceType: "remote" }]);
    expect(p.description).toContain("Requirements\nPython"); expect(p.description).toContain("Equal opportunity"); expect(p.remote).toBe(true);
  });
  it("uses Ashby secondary locations and excludes unlisted postings", () => {
    const job = { title: "Engineer", location: "London, United Kingdom", secondaryLocations: [{ location: "Bengaluru, India" }], jobUrl: "https://jobs.ashbyhq.com/example/abc", descriptionPlain: "Python", publishedAt: "2026-12-01T12:00:00Z", isRemote: true };
    const [p] = parseBoard({ ...board, platform: "ashby" }, { jobs: [job, { ...job, isListed: false }] });
    expect(p.externalId).toBe("ashby:example:abc"); expect(p.place).toContain("India"); expect(p.postedAt).toBe("2026-12-01T12:00:00.000Z");
  });
  it("filters country, city, keyword, remote and unknown posting dates conservatively", () => {
    const [p] = parseBoard(board, response);
    const query = { ...EMPTY_QUERY, keywords: "Python", country: "in" };
    expect(boardMatches(p, query)).toBe(true);
    expect(boardMatches(p, { ...query, country: "us" })).toBe(false);
    expect(boardMatches(p, { ...query, place: "Mumbai" })).toBe(false);
    expect(boardMatches(p, { ...query, remoteOnly: true })).toBe(false);
    expect(boardMatches(p, { ...query, postedWithin: "week" })).toBe(false);
  });
  it("fetches through the bounded shared HTTP client", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(response))));
    expect(await fetchBoard(board, { ...EMPTY_QUERY, country: "in" })).toHaveLength(1);
  });
  it("follows Lever pagination instead of silently truncating", async () => {
    const row = { id: "a", text: "Engineer", hostedUrl: "https://example.com/a", descriptionPlain: "SQL" };
    const fetch = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ ...row, id: String(i) }))))).mockResolvedValueOnce(new Response("[]"));
    vi.stubGlobal("fetch", fetch);
    expect(await fetchBoard({ ...board, platform: "lever" }, EMPTY_QUERY)).toHaveLength(100);
    expect(String(fetch.mock.calls[1][0])).toContain("skip=100");
  });
});
