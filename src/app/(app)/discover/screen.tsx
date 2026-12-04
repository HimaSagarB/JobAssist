"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { toastResult } from "@/components/toast";
import { companyBoardFromInput, type CompanyBoard, type DiscoverySettings } from "@/lib/job-search/discovery-types";
import type { Coverage } from "@/lib/job-search/discovery";
import type { Country } from "@/lib/job-search/countries";
import type { SearchQuery, ShownPosting } from "@/lib/job-search/search";
import { SearchFields, RemoteOnlyField } from "../jobs/search-fields";
import { PostingResults } from "../jobs/posting-results";
import { saveDiscovery, refreshDiscovery } from "./actions";

export function DiscoveryScreen(props: { settings: DiscoverySettings; query: SearchQuery; countries: readonly Country[]; postings: ShownPosting[]; coverage: Coverage[]; at: string | null; today: string; career: { months: number; skills: number; excluded: number; review: string[] } }) {
  const [settings, setSettings] = useState(props.settings);
  const [query, setQuery] = useState(props.query);
  const [company, setCompany] = useState("");
  const [platform, setPlatform] = useState<"greenhouse" | "lever" | "ashby">("greenhouse");
  const [board, setBoard] = useState("");
  const [error, setError] = useState("");
  const [coverage, setCoverage] = useState(props.coverage);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const addBoard = () => {
    let parsed: CompanyBoard;
    try { parsed = companyBoardFromInput(company, platform, board); }
    catch { return setError("Enter a company name and a supported careers link, or a board identifier containing only letters, numbers, underscores or hyphens."); }
    if (settings.boards.length >= 20) return setError("You can follow up to 20 boards.");
    if (settings.boards.some(b => b.platform === parsed.platform && b.board.toLowerCase() === parsed.board.toLowerCase())) return setError("That board is already followed.");
    setSettings({ ...settings, boards: [...settings.boards, parsed] });
    setCompany(""); setBoard(""); setError("");
  };
  const save = (refresh: boolean) => startTransition(async () => {
    const result = toastResult(await saveDiscovery({ settings, query }));
    if (!result.ok) { setError(result.error); return; }
    setError("");
    if (refresh) {
      const refreshed = toastResult(await refreshDiscovery({}));
      if (refreshed.ok) setCoverage(refreshed.data.coverage);
    }
    router.refresh();
  });
  return <div className="flex min-w-0 flex-col gap-6">
    <PageHeader title="Combined job feed" description="Company careers and broader job sources, together." />
    <p className="mx-4 sm:mx-10 text-sm text-muted">Choose your sources and companies, then refresh. Your <Link className="underline" href="/search-plan">search plan</Link> filters apply. With career matching on, broader sources prioritize entry-level terms until you have 12 professional months; your saved keywords stay unchanged. Provider results may be cached for up to 30 minutes. <Link className="underline" href="/jobs">Single-source search and saved jobs</Link> · <Link className="underline" href="/settings?section=jobs">Configure API keys</Link></p>
    <section aria-label="Feed preferences" className="mx-4 sm:mx-10 min-w-0 rounded-card border border-line-card bg-card p-5 flex flex-col gap-5">
      <Checkbox label="Match full-time jobs to my current career profile" checked={settings.careerMatching !== false} onChange={e => setSettings({ ...settings, careerMatching: e.target.checked })} hint="Excludes internships, contracts, unconfirmed full-time or experience requirements, and roles above your dated professional experience. Explicit junior/graduate roles can remain for review. Recalculates locally whenever you open this feed. Save preferences to apply." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><SearchFields value={query} onChange={patch => setQuery({ ...query, ...patch })} source="CAREERS" countries={props.countries} /></div>
      <RemoteOnlyField value={query} onChange={patch => setQuery({ ...query, ...patch })} source="CAREERS" />
      <fieldset className="flex flex-col gap-3"><legend className="mb-3 font-medium">Broader sources</legend>
        {(["FREEHIRE", "JSEARCH", "ADZUNA"] as const).map(source => <Checkbox key={source} label={source === "FREEHIRE" ? "FreeHire — no key" : `${source === "JSEARCH" ? "JSearch" : "Adzuna"} — requires your saved API credentials; uses provider quota`} checked={settings.sources.includes(source)} onChange={event => setSettings({ ...settings, sources: event.target.checked ? [...settings.sources, source] : settings.sources.filter(s => s !== source) })} />)}
      </fieldset>
      <h2 className="font-medium">Companies to follow</h2>
      <p className="text-sm text-muted">Paste the company’s Greenhouse, Lever or Ashby careers link; the platform is detected automatically. You can also select a platform and enter its board identifier. Custom careers sites and Lever EU boards are not supported yet. Company names below are your labels.</p>
      <div className="grid gap-3 sm:grid-cols-3"><Input label="Company name" value={company} onChange={e => setCompany(e.target.value)} /><Select label="Hiring platform" value={platform} onChange={e => setPlatform(e.target.value as typeof platform)}><option value="greenhouse">Greenhouse</option><option value="lever">Lever</option><option value="ashby">Ashby</option></Select><Input label="Careers link or board identifier" value={board} onChange={e => setBoard(e.target.value)} /></div>
      <Button variant="secondary" onClick={addBoard} disabled={pending}>Add company</Button>
      <ul>{settings.boards.map((b, i) => <li key={`${b.platform}:${b.board}`} className="flex flex-wrap justify-between gap-3 py-2"><span className="break-all">{b.company} · {b.platform}/{b.board}</span><Button variant="secondary" className="max-w-full whitespace-normal" onClick={() => setSettings({ ...settings, boards: settings.boards.filter((_, index) => index !== i) })} disabled={pending}>Remove {b.company}</Button></li>)}</ul>
      <Checkbox label="Use these sources and companies for the daily job agent" checked={settings.enabled} onChange={e => setSettings({ ...settings, enabled: e.target.checked })} hint="The saved search also becomes the agent’s query. Its existing scoring limits, schedule and approval controls still apply." />
      <p className="text-sm text-muted">Direct boards use conservative text matching for country and city, with no radius search. Some matching jobs may be omitted when locations use abbreviations. Remote does not imply worldwide eligibility. With a posting-date filter, undated jobs are excluded. FreeHire checks up to 5 pages; paid providers check one page per refresh. Your search goes to selected providers; your profile does not.</p>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3"><Button onClick={() => save(false)} disabled={pending}>Save preferences</Button><Button onClick={() => save(true)} disabled={pending}>{pending ? "Working…" : "Save and refresh jobs"}</Button></div>
    </section>
    <section aria-label="Source coverage" className="mx-4 sm:mx-10 flex flex-col gap-2"><h2 className="font-medium">Source coverage</h2><p className="text-sm text-muted">{props.at ? `Saved feed checked ${new Date(props.at).toLocaleString()}.` : "No saved feed yet. Save and refresh to fetch jobs."} Each refresh replaces the last snapshot when at least one source answers. Failed refreshes keep the previous feed.</p>
      {coverage.map((c, i) => <p key={i} className="text-sm">{c.name}: {c.status} · {c.count} jobs · {new Date(c.checkedAt).toLocaleString()} {c.message}</p>)}
    </section>
    {props.settings.careerMatching !== false && <section aria-label="Career matching" className="mx-4 sm:mx-10 rounded-card border border-line-card p-4 text-sm"><h2 className="font-medium">Matched to your current knowledge base</h2><p>{props.career.months} months of dated professional experience · {props.career.skills} skills with saved evidence · {props.career.excluded} jobs excluded by career filters.</p><p>Local match scores show explicit skill overlap, not an AI judgement or a guarantee of eligibility. Missing requirements need review. Internships, education and student leadership do not count as professional tenure. Add month/year dates to professional roles; overlapping months count once. Skills and projects affect ranking on reopening; refresh to fetch new jobs.</p>{props.career.review.map(note => <p key={note}>{note}</p>)}</section>}
    <PostingResults key={JSON.stringify([props.at, props.postings.map(p => [p.source, p.externalId, p.state.score])])} mode="feed" postings={props.postings} today={props.today} localMatching={props.settings.careerMatching !== false} />
  </div>;
}
