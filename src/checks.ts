import type { CheckResult } from "./types.js";

export interface Http {
  fetch: typeof fetch;
  timeoutMs: number;
  githubToken?: string;
  /** Wait before the single retry. 0 disables retries. Default 1200 ms. */
  retryDelayMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** GET returning the status code (or an error string), retrying once on rate limits, 5xx and network errors. */
async function get(http: Http, url: string, headers: Record<string, string> = {}): Promise<number | string> {
  const first = await getOnce(http, url, headers);
  const retry = typeof first === "string" || first === 429 || first >= 500;
  if (!retry || http.retryDelayMs === 0) return first;
  await sleep(http.retryDelayMs ?? 1200);
  return getOnce(http, url, headers);
}

async function getOnce(http: Http, url: string, headers: Record<string, string>): Promise<number | string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), http.timeoutMs);
  try {
    const res = await http.fetch(url, { headers: { "user-agent": "namepilot", ...headers }, signal: controller.signal });
    res.body?.cancel().catch(() => {});
    return res.status;
  } catch (error) {
    return controller.signal.aborted ? "timed out" : `network error: ${(error as Error).message}`;
  } finally {
    clearTimeout(timer);
  }
}

function fromStatus(status: number | string, extra: Record<number, CheckResult> = {}): CheckResult {
  if (typeof status === "string") return { status: "unknown", detail: status };
  if (extra[status]) return extra[status]!;
  if (status === 404) return { status: "free" };
  if (status >= 200 && status < 300) return { status: "taken" };
  if (status === 403 || status === 429) return { status: "unknown", detail: "rate limited" };
  return { status: "unknown", detail: `HTTP ${status}` };
}

const NPM_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

export function npmNameProblem(name: string): string | undefined {
  if (name.length > 214) return "longer than 214 characters";
  if (name !== name.toLowerCase()) return "npm names must be lowercase";
  if (!NPM_NAME.test(name)) return "only lowercase letters, digits, - . _ ~ are allowed";
  return undefined;
}

export async function checkNpm(http: Http, name: string): Promise<CheckResult> {
  const problem = npmNameProblem(name);
  if (problem) return { status: "invalid", detail: problem };
  const path = name.startsWith("@") ? name.replace("/", "%2f") : name;
  return fromStatus(await get(http, `https://registry.npmjs.org/${path}`, { accept: "application/vnd.npm.install-v1+json" }));
}

const GITHUB_NAME = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;

export async function checkGithub(http: Http, name: string): Promise<CheckResult> {
  if (!GITHUB_NAME.test(name)) return { status: "invalid", detail: "letters, digits and single hyphens only" };
  const headers: Record<string, string> = { accept: "application/vnd.github+json" };
  if (http.githubToken) headers.authorization = `Bearer ${http.githubToken}`;
  const result = fromStatus(await get(http, `https://api.github.com/users/${name}`, headers));
  if (result.detail === "rate limited" && !http.githubToken) result.detail = "rate limited, set GITHUB_TOKEN";
  return result;
}

const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Registry RDAP servers for common TLDs; others go through the rdap.org redirector. */
const RDAP: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1/domain/",
  net: "https://rdap.verisign.com/net/v1/domain/",
  dev: "https://pubapi.registry.google/rdap/domain/",
  app: "https://pubapi.registry.google/rdap/domain/",
  page: "https://pubapi.registry.google/rdap/domain/",
};

/** RDAP lookup: a 404 means no registration record, so the domain is probably available. */
export async function checkDomain(http: Http, name: string, tld: string): Promise<CheckResult> {
  const label = name.toLowerCase();
  if (!DOMAIN_LABEL.test(label)) return { status: "invalid", detail: "not a valid domain label" };
  const base = RDAP[tld] ?? "https://rdap.org/domain/";
  const result = fromStatus(await get(http, `${base}${label}.${tld}`, { accept: "application/rdap+json" }));
  return result.status === "free" ? { status: "free", detail: "likely, premium names may cost more" } : result;
}

/** PyPI treats -, _ and . as the same character (PEP 503). */
export async function checkPypi(http: Http, name: string): Promise<CheckResult> {
  const normalized = name.toLowerCase().replace(/[-_.]+/g, "-");
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(normalized)) return { status: "invalid", detail: "not a valid PyPI name" };
  return fromStatus(await get(http, `https://pypi.org/pypi/${normalized}/json`));
}

export async function checkCrates(http: Http, name: string): Promise<CheckResult> {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(name)) return { status: "invalid", detail: "not a valid crate name" };
  return fromStatus(await get(http, `https://crates.io/api/v1/crates/${name}`));
}
