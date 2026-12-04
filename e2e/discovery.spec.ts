import { expect, test } from "@playwright/test";
import { resetData, sql } from "./support";

test.beforeAll(resetData);
test("combines sources and preserves dismissed jobs after reopening", async ({ page }) => {
  await page.goto("/discover");
  await expect(page.getByRole("heading", { name: "Combined job feed" })).toBeVisible();
  await page.getByLabel("Match full-time jobs to my current career profile", { exact: true }).uncheck();
  await page.getByLabel("What", { exact: true }).fill("designer");
  await page.getByLabel("Country", { exact: true }).selectOption("nl");
  await page.getByLabel("FreeHire — no key", { exact: true }).uncheck();
  await page.getByLabel(/^JSearch —/).check();
  await page.getByLabel(/^Adzuna —/).check();
  await page.getByRole("button", { name: "Save and refresh jobs" }).click();
  await expect(page.getByRole("button", { name: "Save preferences", exact: true })).toBeEnabled();
  await expect(page.getByRole("region", { name: "Source coverage" })).toContainText("JSearch: partial");
  await expect(page.getByRole("region", { name: "Source coverage" })).toContainText("Adzuna: failed");
  const list = page.getByRole("list", { name: "Postings" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(list.getByRole("button").first()).toContainText("Saved");
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByLabel(/^JSearch —/)).toBeChecked();
  const [snapshot] = await sql<{ value: string }>('SELECT value FROM "Setting" WHERE key = $1', ["discoverySnapshot"]);
  expect(JSON.parse(snapshot.value).postings).toHaveLength(3);
  await page.getByLabel(/^JSearch —/).uncheck();
  await page.getByRole("button", { name: "Save and refresh jobs" }).click();
  await expect(page.getByRole("button", { name: "Save preferences", exact: true })).toBeEnabled();
  await expect(page.getByRole("region", { name: "Source coverage" })).toContainText("Adzuna: failed");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  const [retained] = await sql<{ value: string }>('SELECT value FROM "Setting" WHERE key = $1', ["discoverySnapshot"]);
  expect(retained.value).toBe(snapshot.value);
  await page.getByLabel("Company name", { exact: true }).fill("Example company");
  await page.getByLabel("Careers link or board identifier", { exact: true }).fill("../private");
  await page.getByRole("button", { name: "Add company" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "board identifier" })).toBeVisible();
  await page.getByLabel("Careers link or board identifier", { exact: true }).fill("https://jobs.ashbyhq.com/example");
  await page.getByRole("button", { name: "Add company" }).click();
  await page.getByRole("button", { name: "Save preferences", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save preferences", exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove Example company" })).toBeVisible();
  await page.screenshot({ path: "test-results/discovery-desktop.png", fullPage: true });
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.getByRole("complementary")).toHaveCSS("width", "48px");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/discovery-mobile.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("full-time feed adapts to professional tenure and skills without refetching", async ({ page }) => {
  await resetData();
  await sql('DELETE FROM "Experience"');
  await sql('DELETE FROM "Project"');
  await sql('DELETE FROM "Skill"');
  await sql('INSERT INTO "Skill" (id,name,sort,"createdAt") VALUES ($1,$2,0,now())', ["matching-react", "React"]);
  const posting = (id: string, description: string, title = id) => ({ source: "FREEHIRE", externalId: id, title, company: "Test employer", place: "Bengaluru, India", remote: false, salary: "", postedAt: null, url: `https://example.com/${id}`, via: "", complete: true, description });
  const raw = [
    posting("React Developer", "Full-time. React. 0-1 years of experience."),
    posting("Python Developer", "Full-time. Python. 0-1 years of experience."),
    posting("One Year Developer", "Full-time. Minimum 1 year of experience."),
    posting("Eighteen Month Developer", "Full-time. Minimum 1.5 years of experience."),
    posting("Software Intern", "Employment Type: Full-time. React internship."),
    posting("Senior Developer", "Full-time. React."),
    posting("Unknown Employment Developer", "React. 0 years of experience."),
  ];
  const snapshot = JSON.stringify({ postings: raw, coverage: [], at: new Date().toISOString() });
  await sql('INSERT INTO "Setting" (key,value,"updatedAt") VALUES ($1,$2,now()),($3,$4,now()) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', ["discovery", JSON.stringify({ enabled: true, sources: ["FREEHIRE"], boards: [] }), "discoverySnapshot", snapshot]);
  await page.goto("/discover");
  const list = page.getByRole("list", { name: "Postings", exact: true });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").first()).toContainText("React Developer");
  await expect(page.getByRole("region", { name: "Career matching" })).toContainText("0 months");
  await expect(page.getByRole("button", { name: "Score again", exact: true })).toHaveCount(0);
  const today = new Date();
  const oneYearAgo = new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), 1));
  await sql('INSERT INTO "Experience" (id,role,company,location,descriptor,bullets,"startYear","startMonth",current,sort,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,0,now(),now())', ["matching-role", "Software Engineer", "Example", "Bengaluru", "", "", oneYearAgo.getUTCFullYear(), oneYearAgo.getUTCMonth() + 1]);
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "Career matching" })).toContainText("12 months");
  const eighteenAgo = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 18, 1));
  await sql('UPDATE "Experience" SET "startYear"=$1,"startMonth"=$2 WHERE id=$3', [eighteenAgo.getUTCFullYear(), eighteenAgo.getUTCMonth() + 1, "matching-role"]);
  await sql('UPDATE "Skill" SET name=$1 WHERE id=$2', ["Python", "matching-react"]);
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(4);
  await expect(list.getByRole("listitem").first()).toContainText("Python Developer");
  await expect(page.getByRole("region", { name: "Career matching" })).toContainText("18 months");
  const [unchanged] = await sql<{ value: string }>('SELECT value FROM "Setting" WHERE key=$1', ["discoverySnapshot"]);
  expect(unchanged.value).toBe(snapshot);
  await page.screenshot({ path: "test-results/adaptive-career-matching.png", fullPage: true });
});
