import { checkCrates, checkDomain, checkGithub, checkNpm, checkPypi, type Http } from "./checks.js";
import { pronounceability, suggest } from "./generate.js";
import { similarRisk } from "./similar.js";
import type { CheckOptions, CheckResult, NameReport, SuggestOptions, Target } from "./types.js";

export const DEFAULT_TARGETS: Target[] = ["github", "npm", "pypi"];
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
  // No single platform dominates: a .com, a GitHub name and a package name matter about equally.
  for (const [tld, r] of Object.entries(report.domains)) add(points(r, tld === "com" ? 18 : 10), tld === "com" ? 18 : 10);
  if (report.github) add(points(report.github, 18), 18);
  if (report.npm) add(points(report.npm, 18), 18);
  if (report.similar) add(report.similar.level === "ok" ? 8 : report.similar.level === "risky" ? 3 : 0, 8);
  if (report.pypi) add(points(report.pypi, 6), 6);
  if (report.crates) add(points(report.crates, 4), 4);
  const len = report.name.replace(/^@[^/]+\//, "").length;
  add(len <= 5 ? 12 : len <= 7 ? 9 : len <= 9 ? 5 : 0, 12);
  add(pronounceability(report.name) * 6, 6);
  return Math.round((got / max) * 100);
}

/** Not taken or invalid anywhere that was checked (unknown counts as possibly free), and not blocked by npm's similarity rule. */
export function isAvailable(report: Omit<NameReport, "score" | "available">): boolean {
  const results = [report.npm, report.github, report.pypi, report.crates, ...Object.values(report.domains)].filter((r): r is CheckResult => r !== undefined);
  return results.every((r) => r.status === "free" || r.status === "unknown") && report.similar?.level !== "blocked";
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
    const report: Omit<NameReport, "score" | "available"> = { name, domains: {} };
    if (targets.has("npm")) {
      report.similar = similarRisk(name);
      tasks.push(async () => void (report.npm = await checkNpm(http, name)));
    }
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
    available: isAvailable(r),
    score: score(r),
  }));
}

/** Generate names from a description, check them, and rank them best first. */
export async function find(description: string, options: CheckOptions & SuggestOptions = {}): Promise<NameReport[]> {
  const reports = await check(suggest(description, options), options);
  return reports.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
