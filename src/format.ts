import type { CheckResult, NameReport, SimilarResult } from "./types.js";

export type OutputFormat = "table" | "markdown" | "json";

const MARK: Record<CheckResult["status"], string> = { free: "✓", taken: "✗", unknown: "?", invalid: "–" };
const SIMILAR: Record<SimilarResult["level"], string> = { ok: "✓", risky: "⚠", blocked: "✗" };

function columns(reports: NameReport[]): Array<{ title: string; cell: (r: NameReport) => string }> {
  const cols: Array<{ title: string; cell: (r: NameReport) => string }> = [{ title: "name", cell: (r) => r.name }];
  const tlds = [...new Set(reports.flatMap((r) => Object.keys(r.domains)))];
  for (const tld of tlds) cols.push({ title: `.${tld}`, cell: (r) => (r.domains[tld] ? MARK[r.domains[tld]!.status] : "") });
  if (reports.some((r) => r.github)) cols.push({ title: "github", cell: (r) => (r.github ? MARK[r.github.status] : "") });
  if (reports.some((r) => r.npm)) {
    cols.push({ title: "npm", cell: (r) => (r.npm ? MARK[r.npm.status] : "") });
    cols.push({ title: "similar", cell: (r) => (r.similar ? SIMILAR[r.similar.level] + (r.similar.match ? ` ${r.similar.match}` : "") : "") });
  }
  if (reports.some((r) => r.pypi)) cols.push({ title: "pypi", cell: (r) => (r.pypi ? MARK[r.pypi.status] : "") });
  if (reports.some((r) => r.crates)) cols.push({ title: "crates", cell: (r) => (r.crates ? MARK[r.crates.status] : "") });
  cols.push({ title: "score", cell: (r) => String(r.score) });
  return cols;
}

function notes(reports: NameReport[]): string[] {
  const out: string[] = [];
  for (const r of reports) {
    if (r.npm?.status === "invalid") out.push(`${r.name}: ${r.npm.detail}`);
    if (r.similar && r.similar.level !== "ok") out.push(`${r.name}: npm will ${r.similar.level === "blocked" ? "reject" : "likely reject"} it (${r.similar.reason})`);
  }
  const limited = reports.some((r) => r.github?.detail?.includes("GITHUB_TOKEN"));
  if (limited) out.push("GitHub rate limit reached: set GITHUB_TOKEN for 5,000 checks an hour.");
  return out;
}

const legend = (reports: NameReport[]) =>
  `✓ free  ✗ taken  ? unknown  – not a valid name there${reports.some((r) => r.similar) ? "  ⚠ npm may refuse it (too similar to a popular package)" : ""}`;

function table(reports: NameReport[], header?: string): string {
  const cols = columns(reports);
  const rows = [cols.map((c) => c.title), ...reports.map((r) => cols.map((c) => c.cell(r)))];
  const widths = cols.map((_, i) => Math.max(...rows.map((row) => [...row[i]!].length)));
  const line = (row: string[]) => row.map((cell, i) => cell + " ".repeat(widths[i]! - [...cell].length)).join("  ").trimEnd();
  const out = header ? [header, ""] : [];
  out.push(...rows.map((row) => `  ${line(row)}`), "", `  ${legend(reports)}`);
  const n = notes(reports);
  if (n.length) out.push("", ...n.map((x) => `  ! ${x}`));
  return out.join("\n");
}

function markdown(reports: NameReport[], header?: string): string {
  const cols = columns(reports);
  const out = header ? [`**${header}**`, ""] : [];
  out.push(`| ${cols.map((c) => c.title).join(" | ")} |`, `|${cols.map(() => "---").join("|")}|`);
  for (const r of reports) out.push(`| ${cols.map((c) => c.cell(r).replace(/\|/g, "\\|")).join(" | ")} |`);
  out.push("", legend(reports));
  const n = notes(reports);
  if (n.length) out.push("", ...n.map((x) => `- ${x}`));
  return out.join("\n");
}

export function formatReports(reports: NameReport[], format: OutputFormat = "table", header?: string): string {
  if (format === "json") return JSON.stringify(reports, null, 2);
  if (reports.length === 0) return "No names to show.";
  return format === "markdown" ? markdown(reports, header) : table(reports, header);
}
