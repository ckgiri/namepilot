import { checkCrates, checkDomain, checkGithub, checkNpm, checkPypi, type Http } from "./checks.js";
import { pronounceability, suggest } from "./generate.js";
import { similarRisk } from "./similar.js";
import type { CheckOptions, CheckResult, NameReport, SuggestOptions, Target } from "./types.js";

export const DEFAULT_TARGETS: Target[] = ["npm", "github", "pypi"];
export const DEFAULT_TLDS = ["com", "dev"];

/** Run tasks with at most `limit` in flight. */
async function pool<T>(tasks: Array<() => Promise<T>>, limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]!();
    }
  });
  await Promise.all(workers);
  return results;
}

const points = (r: CheckResult | undefined, weight: number) => (!r || r.status === "invalid" ? 0 : r.status === "free" ? weight : r.status === "unknown" ? weight / 2 : 0);

export function score(report: Omit<NameReport, "score" | "available">): number {
  let got = 0;
  let max = 0;
  const add = (value: number, weight: number) => {
    got += value;
    max += weight;
  };
  add(points(report.npm, 40), 40);
  add(report.similar.level === "ok" ? 15 : report.similar.level === "risky" ? 5 : 0, 15);
  if (report.github) add(points(report.github, 12), 12);
  for (const [tld, r] of Object.entries(report.domains)) add(points(r, tld === "com" ? 8 : 6), tld === "com" ? 8 : 6);
  if (report.pypi) add(points(report.pypi, 4), 4);
  if (report.crates) add(points(report.crates, 3), 3);
  const len = report.name.replace(/^@[^/]+\//, "").length;
  add(len <= 5 ? 10 : len <= 7 ? 7 : len <= 9 ? 4 : 0, 10);
  add(pronounceability(report.name) * 6, 6);
  const raw = Math.round((got / max) * 100);
  return report.npm.status === "taken" || report.similar.level === "blocked" ? Math.min(raw, 20) : raw;
}

/** Check names everywhere at once. Results keep the input order. */
export async function check(names: string[], options: CheckOptions = {}): Promise<NameReport[]> {
  const targets = new Set(options.targets ?? DEFAULT_TARGETS);
  const tlds = options.tlds ?? DEFAULT_TLDS;
  const http: Http = {
    fetch: options.fetch ?? fetch,
    timeoutMs: options.timeoutMs ?? 8000,
    githubToken: options.githubToken ?? process.env.GITHUB_TOKEN,
    retryDelayMs: options.retryDelayMs,
  };

  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  const tasks: Array<() => Promise<void>> = [];
  const reports = unique.map((name) => {
    const bare = name.replace(/^@[^/]+\//, "");
    const report: Omit<NameReport, "score" | "available"> = { name, npm: { status: "unknown" }, similar: similarRisk(name), domains: {} };
    tasks.push(async () => void (report.npm = await checkNpm(http, name)));
    if (targets.has("github")) tasks.push(async () => void (report.github = await checkGithub(http, bare)));
    if (targets.has("pypi")) tasks.push(async () => void (report.pypi = await checkPypi(http, bare)));
    if (targets.has("crates")) tasks.push(async () => void (report.crates = await checkCrates(http, bare)));
    for (const tld of tlds) report.domains[tld] = { status: "unknown" }; // fixes column order
    for (const tld of tlds) tasks.push(async () => void (report.domains[tld] = await checkDomain(http, bare.replace(/[._]/g, "-"), tld)));
    return report;
  });

  await pool(tasks, options.concurrency ?? 8);
  return reports.map((r) => ({
    ...r,
    available: r.npm.status === "free" && r.similar.level !== "blocked",
    score: score(r),
  }));
}

/** Generate names from a description, check them, and rank them best first. */
export async function find(description: string, options: CheckOptions & SuggestOptions = {}): Promise<NameReport[]> {
  const reports = await check(suggest(description, options), options);
  return reports.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
