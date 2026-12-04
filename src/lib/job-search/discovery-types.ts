import { z } from "zod";

export const companyBoardSchema = z.object({
  company: z.string().trim().min(1).max(200),
  platform: z.enum(["greenhouse", "lever", "ashby"]),
  board: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,100}$/, "Enter the board identifier from the company's careers URL."),
});
export const discoverySettingsSchema = z.object({
  enabled: z.boolean(),
  careerMatching: z.boolean().optional(),
  sources: z.array(z.enum(["FREEHIRE", "JSEARCH", "ADZUNA"])).max(3),
  boards: z.array(companyBoardSchema).max(20),
});
export type CompanyBoard = z.infer<typeof companyBoardSchema>;
/** Accept a public careers-board URL, while persisting only a validated identifier. */
export function companyBoardFromInput(company: string, platform: CompanyBoard["platform"], value: string): CompanyBoard {
  let board = value.trim();
  if (board.startsWith("https://")) {
    const url = new URL(board);
    const hosts: Record<string, CompanyBoard["platform"]> = {
      "boards.greenhouse.io": "greenhouse", "job-boards.greenhouse.io": "greenhouse",
      "jobs.lever.co": "lever", "jobs.ashbyhq.com": "ashby",
    };
    const detected = hosts[url.hostname];
    if (!detected || url.username || url.password || url.port) throw new Error("Use a supported public careers board URL.");
    platform = detected;
    board = url.pathname.split("/")[1] ?? "";
  }
  return companyBoardSchema.parse({ company, platform, board });
}
export type DiscoverySettings = z.infer<typeof discoverySettingsSchema>;
export const EMPTY_DISCOVERY: DiscoverySettings = { enabled: false, sources: ["FREEHIRE"], boards: [] };
