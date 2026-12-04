import type { ProfileData } from "@/lib/profile";
import type { FoundPosting } from "./search";
import type { SearchQuery } from "./search";
import type { PostingFit } from "@/lib/fit";

export type CareerProfile = { months: number; skills: string[]; review: string[] };
export type CareerMatch = { eligible: boolean; reasons: string[]; fit: PostingFit };

/** Prioritize early-career retrieval without permanently narrowing saved keywords. */
export function careerSearchQuery(query: SearchQuery, profile: CareerProfile): SearchQuery {
  if (profile.months >= 12 || /\b(junior|graduate|entry|fresher|intern)\b/i.test(query.keywords)) return query;
  return { ...query, keywords: `${query.keywords} entry level`.trim().slice(0, 200) };
}
const normalize = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, " ").trim();
const aliases = (s: string) => {
  const key = normalize(s);
  const groups = [["react js", "reactjs", "react"], ["node js", "nodejs"], ["javascript", "js"], ["rest api design", "rest apis", "rest api", "restful"], ["data structures algorithms", "data structures", "algorithms"], ["oops", "oop", "object oriented"]];
  return groups.find(g => g.includes(key)) ?? [key];
};
const mentions = (text: string, skill: string) => aliases(skill).some(s => (` ${normalize(text)} `).includes(` ${s} `));
const NON_PROFESSIONAL = /\b(student|club|volunteer|intern(?:ship)?|trainee|teaching assistant|research assistant|campus|society)\b/i;
const TECH = ["React", "Node.js", "JavaScript", "TypeScript", "Java", "Python", "C", "C++", "C#", "Go", "Rust", "SQL", "MySQL", "PostgreSQL", "Firebase", "AWS", "Docker", "Kubernetes", "Git", "HTML", "CSS", "REST APIs", "Playwright", "Selenium", "Scikit-learn"];

/** Count completed, non-overlapping calendar months. Never turn projects or
 * education into employment, or guess missing months from year-only dates. */
export function careerProfile(profile: Pick<ProfileData, "experience" | "projects" | "skills">, now = new Date()): CareerProfile {
  const review: string[] = [];
  const months = new Set<number>();
  const today = now.getUTCFullYear() * 12 + now.getUTCMonth();
  for (const role of profile.experience) {
    if (!role.role.trim() || NON_PROFESSIONAL.test(role.role)) continue;
    if (!role.startYear || !role.startMonth || (!role.current && (!role.endYear || !role.endMonth))) {
      review.push(`Add month and year dates to ${role.role} to count its experience.`); continue;
    }
    const start = role.startYear * 12 + role.startMonth - 1;
    const end = Math.min(today, role.current ? today : role.endYear! * 12 + role.endMonth!);
    if (start > today || end < start || start < 1900 * 12) { review.push(`Review the dates for ${role.role}.`); continue; }
    for (let month = start; month < end; month++) months.add(month);
  }
  const evidence = [...profile.projects.map(p => p.bullets), ...profile.experience.map(e => e.bullets)].join("\n");
  const named = profile.skills.map(s => s.name).filter(s => s.trim());
  // Explicit technologies in project/role descriptions are skill evidence too.
  const inferred = TECH.filter(s => !["C", "Go"].includes(s) && mentions(evidence, s) && !new RegExp(`\\b(?:no|without|lack(?:ing)?)\\s+${normalize(s).replace(/[+]/g, "\\+")}`, "i").test(normalize(evidence)));
  const skills = [...new Map([...named, ...inferred].map(s => [aliases(s)[0], s])).values()];
  return { months: months.size, skills, review };
}

export function employmentKind(posting: Pick<FoundPosting, "title" | "description" | "employmentType">): "full-time" | "internship" | "other" | "unknown" {
  const title = posting.title;
  const metadata = (posting.employmentType ?? "").replaceAll("_", " ");
  const body = posting.description;
  if (/\b(intern|internship|apprentice|apprenticeship|co[ -]?op)\b/i.test(`${title} ${metadata}`) || /(?:employment|job|position)\s*type\s*:\s*(?:full[ -]?time\s*[,;/|-]?\s*)?(?:intern|internship)|(?:this|the) (?:role|position) is an internship/i.test(body)) return "internship";
  if (/part[ -]?time|contract|freelance|temporary/i.test(`${title} ${metadata}`) || /(?:employment|job|position)\s*type\s*:\s*(?:full[ -]?time\s*)?(?:part[ -]?time|contract|freelance|temporary)|(?:this|the) (?:role|position) is (?:a )?(?:contract|temporary)/i.test(body)) return "other";
  if (/full[ -]?time|fulltime/i.test(metadata) || /\bfull[ -]?time\b/i.test(`${title} ${body}`)) return "full-time";
  return "unknown";
}

/** Required experience only; preferred skills and company age are not minima. */
export function requiredYears(description: string): number | null {
  const values: number[] = [];
  const patterns = [
    /(\d+(?:\.\d+)?)\s*(?:[-–—]|to)\s*\d+(?:\.\d+)?\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:(?:relevant|professional|commercial|industry|hands[- ]on|software development|engineering|work)\s+){0,3}experience/gi,
    /(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:(?:relevant|professional|commercial|industry|hands[- ]on|software development|engineering|work)\s+){0,3}experience/gi,
    /experience\s*(?:required|requirement)?\s*[:=]\s*(\d+(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*\d+(?:\.\d+)?)?\s*\+?\s*(?:years?|yrs?)/gi,
  ];
  // Keep line-level context; ordinary sentence punctuation still separates prose.
  for (const clause of description.split(/\n|[;!?]|\.(?:\s|$)/)) {
    if (/\b(preferred|preferably|nice to have|desirable|bonus|not required)\b/i.test(clause)) continue;
    for (const pattern of patterns) {
      for (const m of clause.matchAll(pattern)) {
        // The single-number pattern must not read the upper end of 0–2 as 2.
        if (m.index && /(?:\d\s*[-–—]|\bto)\s*$/.test(clause.slice(0, m.index))) continue;
        const n = Number(m[1]); if (n >= 0 && n <= 50) values.push(n);
      }
    }
    for (const m of clause.matchAll(/(\d+)\s*(?:[-–—]|to)\s*\d+\s*months?\s+(?:of\s+)?(?:(?:relevant|professional|work)\s+)?experience/gi)) values.push(Number(m[1]) / 12);
    for (const m of clause.matchAll(/(\d+)\s*\+?\s*months?\s+(?:of\s+)?(?:(?:relevant|professional|work)\s+)?experience/gi)) {
      if (m.index && /(?:\d\s*[-–—]|\bto)\s*$/.test(clause.slice(0, m.index))) continue;
      values.push(Number(m[1]) / 12);
    }
  }
  return values.length ? Math.max(...values) : null;
}

export function matchCareer(posting: FoundPosting, profile: CareerProfile): CareerMatch {
  const reasons: string[] = [];
  const kind = employmentKind(posting);
  if (kind !== "full-time") reasons.push(kind === "internship" ? "Internships are excluded." : kind === "other" ? "Not a full-time permanent role." : "Full-time employment is not confirmed.");
  const years = requiredYears(posting.description);
  const explicitEntry = /\b(?:junior|freshers?|entry[- ]?level|new[- ]grad(?:uate)?|graduate (?:engineer|engineering trainee|developer|trainee)|(?:engineer|developer)\s+i|sde\s*1)\b/i.test(posting.title)
    || /\b(?:freshers? (?:eligible|welcome)|no (?:prior |professional |work )?experience (?:is )?(?:required|necessary)|entry[- ]level (?:role|position))\b/i.test(posting.description);
  if (years === null && !explicitEntry) reasons.push("Professional experience requirement is not confirmed; review the original posting.");
  if (years !== null && years * 12 > profile.months) reasons.push(`Requires ${years} years; your dated professional experience is ${(profile.months / 12).toFixed(1)} years.`);
  const seniorMinimum = /\b(staff|principal|director|head|lead)\b/i.test(posting.title) ? 60 : /\b(senior|sr\.?|manager)\b/i.test(posting.title) ? 36 : 0;
  if (profile.months < seniorMinimum) reasons.push("The title indicates a more experienced role.");
  if (profile.months < 24 && /\b(?:engineer|developer)\s+(?:ii|2)\b/i.test(posting.title)) reasons.push("Level II role needs experience review after two years.");
  if (profile.months < 48 && /\b(?:engineer|developer)\s+(?:iii|3|iv|4)\b/i.test(posting.title)) reasons.push("Advanced role level exceeds the current experience band.");
  const matched = profile.skills.filter(s => mentions(`${posting.title}\n${posting.description}`, s));
  const missing = TECH.filter(s => mentions(posting.description, s) && !profile.skills.some(p => aliases(p).some(a => aliases(s).includes(a))));
  const score = Math.min(100, 40 + Math.min(matched.length, 8) * 7);
  return { eligible: reasons.length === 0, reasons, fit: {
    score: reasons.length ? Math.min(39, score) : score,
    reasons: [matched.length ? `Saved skill/project evidence: ${matched.slice(0, 8).join(", ")}.` : "No explicit overlap with your saved skills was found.", `${(profile.months / 12).toFixed(1)} years of dated professional experience; ${years === null ? "posting does not state a recognized minimum" : `posting minimum ${years} years`}.`],
    redFlags: [...reasons, ...(missing.length ? [`Mentioned technologies without saved evidence: ${missing.slice(0, 6).join(", ")}.`] : []), ...profile.review, ...(years === null ? ["Entry-level title/wording used; exact experience requirement needs review."] : [])].slice(0, 5),
  } };
}

/** Both feed and agent call this against a newly loaded profile. */
export function rankCareerPostings(postings: FoundPosting[], profile: CareerProfile) {
  return postings.map(posting => ({ posting, match: matchCareer(posting, profile) })).filter(p => p.match.eligible).sort((a, b) => b.match.fit.score - a.match.fit.score);
}
