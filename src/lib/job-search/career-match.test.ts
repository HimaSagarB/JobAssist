import { describe, expect, it } from "vitest";
import { careerProfile, careerSearchQuery, employmentKind, matchCareer, rankCareerPostings, requiredYears } from "./career-match";
import { EMPTY_QUERY } from "./search";
import type { ExperienceItem, ProfileData } from "@/lib/profile";
import type { FoundPosting } from "./search";

const now = new Date("2026-12-04T00:00:00Z");
const role = (extra: Partial<ExperienceItem> = {}): ExperienceItem => ({ id: "e", role: "Software Engineer", company: "Example", location: "India", descriptor: "", bullets: "", startYear: 2025, startMonth: 12, endYear: null, endMonth: null, current: true, skillIds: [], ...extra });
const profile = (experience: ExperienceItem[] = [], skills: string[] = []): Pick<ProfileData, "experience" | "projects" | "skills"> => ({ experience, projects: [], skills: skills.map(name => ({ id: name, name })) });
const job = (extra: Partial<FoundPosting> = {}): FoundPosting => ({ source: "FREEHIRE", externalId: "1", title: "Software Engineer", company: "Example", place: "Bengaluru", remote: null, salary: "", postedAt: null, url: "https://example.com/1", via: "", complete: true, description: "Full-time. JavaScript and React. 0–2 years of experience.", ...extra });

describe("dated professional tenure", () => {
  it("does not count student leadership, internships or projects as employment", () => {
    expect(careerProfile(profile([role({ role: "Student Leader" }), role({ role: "Software Intern" })]), now).months).toBe(0);
  });
  it("counts concurrent roles once and advances through 1 and 1.5 years", () => {
    expect(careerProfile(profile([role(), role({ startMonth: 6 })]), now).months).toBe(18);
    expect(careerProfile(profile([role()]), now).months).toBe(12);
    expect(careerProfile(profile([role()]), new Date("2027-06-01Z")).months).toBe(18);
  });
  it("does not guess year-only dates or count future jobs", () => {
    const p = careerProfile(profile([role({ startMonth: null }), role({ startYear: 2027 })]), now);
    expect(p.months).toBe(0); expect(p.review.length).toBeGreaterThan(0);
  });
});

describe("employment and experience gates", () => {
  it("rejects full-time internships even with conflicting provider metadata", () => {
    expect(employmentKind(job({ title: "Software Engineer Intern", employmentType: "Full-time" }))).toBe("internship");
    expect(matchCareer(job({ title: "Intern" }), careerProfile(profile(), now)).eligible).toBe(false);
  });
  it("does not reject full-time jobs just because mentoring interns is mentioned", () => {
    expect(employmentKind(job({ description: "Full-time. You may mentor interns." }))).toBe("full-time");
  });
  it("excludes contract, part-time and unknown employment", () => {
    for (const extra of [{ employmentType: "Contract" }, { title: "Part-time Developer" }, { description: "Employment Type: Full-time contract" }, { description: "Build applications with React." }]) expect(matchCareer(job(extra), careerProfile(profile(), now)).eligible).toBe(false);
    expect(employmentKind(job({ description: "Build software", employmentType: "FullTime" }))).toBe("full-time");
    expect(employmentKind(job({ description: "Build software", employmentType: "FULL_TIME" }))).toBe("full-time");
    expect(employmentKind(job({ description: "Permanent position", employmentType: "permanent" }))).toBe("unknown");
  });
  it("reads lower bounds, decimals and months, without using company age or preferred experience", () => {
    expect(requiredYears("Minimum 1.5 years of professional experience")).toBe(1.5);
    expect(requiredYears("0-2 years of experience")).toBe(0);
    expect(requiredYears("18 months of experience")).toBe(1.5);
    expect(requiredYears("Experience Required: 3 - 5 years")).toBe(3);
    expect(requiredYears("Experience Required: 0 to 2 yrs")).toBe(0);
    expect(requiredYears("Minimum 1.5 yrs of experience")).toBe(1.5);
    expect(requiredYears("6-18 months of experience")).toBe(0.5);
    expect(requiredYears("At least 4 years of college. 0-1 years of experience.")).toBe(0);
    expect(requiredYears("We have been in business for 20 years. 3 years of experience preferred.")).toBe(null);
  });
  it("starts with entry-level jobs and opens 1 / 1.5 year requirements as tenure grows", () => {
    const junior = careerProfile(profile(), now);
    expect(matchCareer(job(), junior).eligible).toBe(true);
    const one = job({ description: "Full-time. Minimum 1 year of experience" });
    const eighteen = job({ description: "Full-time. Minimum 1.5 years of experience" });
    expect(matchCareer(one, junior).eligible).toBe(false);
    expect(matchCareer(one, careerProfile(profile([role()]), now)).eligible).toBe(true);
    expect(matchCareer(eighteen, careerProfile(profile([role()]), now)).eligible).toBe(false);
    expect(matchCareer(eighteen, careerProfile(profile([role({ startMonth: 6 })]), now)).eligible).toBe(true);
  });
  it("blocks senior and numbered advanced titles even if experience is omitted", () => {
    for (const title of ["Senior Engineer", "Staff Engineer", "Engineering Manager", "Software Engineer II", "Software Engineer III"]) expect(matchCareer(job({ title }), careerProfile(profile(), now)).eligible).toBe(false);
  });
  it("does not present ambiguous generic or specialist roles as confirmed entry-level jobs", () => {
    const p = careerProfile(profile(), now);
    expect(matchCareer(job({ title: "Specialist Software Engineer", description: "Full-time. Python and AWS." }), p).eligible).toBe(false);
    expect(matchCareer(job({ title: "Junior Software Engineer", description: "Full-time. React." }), p).eligible).toBe(true);
  });
});

describe("live knowledge-based ranking", () => {
  it("prioritizes entry-level retrieval initially and broadens automatically with experience", () => {
    const query = { ...EMPTY_QUERY, keywords: "software" };
    expect(careerSearchQuery(query, careerProfile(profile(), now)).keywords).toBe("software entry level");
    expect(careerSearchQuery(query, careerProfile(profile([role()]), now))).toBe(query);
    expect(query.keywords).toBe("software");
  });
  it("reorders jobs when skills are changed rather than reusing an old score", () => {
    const jobs = [job({ externalId: "react", description: "Full-time. React and JavaScript. 0 years of experience." }), job({ externalId: "python", description: "Full-time. Python and SQL. 0 years of experience." })];
    expect(rankCareerPostings(jobs, careerProfile(profile([], ["React.js", "JavaScript"]), now))[0].posting.externalId).toBe("react");
    expect(rankCareerPostings(jobs, careerProfile(profile([], ["Python", "SQL"]), now))[0].posting.externalId).toBe("python");
  });
  it("includes explicit project technology evidence but not ambiguous prose", () => {
    const p = profile();
    p.projects = [{ ...role(), id: "project", name: "Web app", link: "", bullets: "Built a React.js frontend and Firebase backend. We go to the cloud.", skillIds: [] }];
    const career = careerProfile(p, now);
    expect(career.skills).toContain("React"); expect(career.skills).toContain("Firebase"); expect(career.skills).not.toContain("Go");
    expect(matchCareer(job(), career).fit.score).toBeGreaterThan(40);
  });
});
