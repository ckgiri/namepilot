export type Status = "free" | "taken" | "unknown" | "invalid";

export interface CheckResult {
  status: Status;
  /** Short explanation, e.g. "rate limited" or "Organization". */
  detail?: string;
}

/** Prediction of npm's undocumented "too similar to existing package" publish check. */
export interface SimilarResult {
  level: "ok" | "risky" | "blocked";
  /** The existing package the name collides with. */
  match?: string;
  reason?: string;
}

export type Target = "npm" | "github" | "pypi" | "crates";

export interface NameReport {
  name: string;
  /** Each platform is present only when it was checked. */
  npm?: CheckResult;
  /** npm's similarity rule; present when npm was checked. */
  similar?: SimilarResult;
  github?: CheckResult;
  pypi?: CheckResult;
  crates?: CheckResult;
  /** Keyed by TLD, e.g. { com: ..., dev: ... }. */
  domains: Record<string, CheckResult>;
  /** Not taken anywhere that was checked (unknown counts as possibly free) and not blocked by npm's similarity rule. */
  available: boolean;
  /** 0-100: availability across all checked platforms, then length and pronounceability. */
  score: number;
}

export interface CheckOptions {
  /** Default: npm, github, pypi. */
  targets?: Target[];
  /** Domains to check. Default: com, dev. Pass [] to skip. */
  tlds?: string[];
  /** Raises GitHub's limit from 60 to 5,000 requests an hour. Default: GITHUB_TOKEN env. */
  githubToken?: string;
  /** Parallel requests. Default 8. */
  concurrency?: number;
  /** Per-request timeout. Default 8000 ms. */
  timeoutMs?: number;
  /** Wait before retrying a rate-limited or failed request once. 0 disables retries. Default 1200 ms. */
  retryDelayMs?: number;
  fetch?: typeof fetch;
}

export interface SuggestOptions {
  /** Default 20. */
  count?: number;
  /** Default 4. */
  minLength?: number;
  /** Default 10. */
  maxLength?: number;
}
