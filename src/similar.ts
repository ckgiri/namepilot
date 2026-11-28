import { POPULAR } from "./data/popular.js";
import type { SimilarResult } from "./types.js";

/** npm compares names with punctuation removed: "ch-alk" collides with "chalk". */
export const normalize = (name: string) => name.toLowerCase().replace(/[-._]/g, "");

export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length]!;
}

const POPULAR_NORMALIZED = POPULAR.map((name) => ({ name, norm: normalize(name) }));

/**
 * Predict npm's typosquatting filter against the most-downloaded packages.
 * npm does not document the rule, so this is a heuristic: "blocked" is near-certain, "risky" means
 * the name looks like a popular package (one edit away, or a popular name plus up to two letters).
 */
export function similarRisk(name: string): SimilarResult {
  if (name.startsWith("@")) return { level: "ok" }; // scoped names are exempt
  const norm = normalize(name);
  for (const p of POPULAR_NORMALIZED) {
    if (p.name === name) continue;
    if (p.norm === norm) return { level: "blocked", match: p.name, reason: `same as "${p.name}" without punctuation` };
  }
  for (const p of POPULAR_NORMALIZED) {
    if (p.name === name || p.norm.length < 4 || Math.abs(p.norm.length - norm.length) > 2) continue;
    if (editDistance(norm, p.norm) <= 1) return { level: "risky", match: p.name, reason: `one letter away from "${p.name}"` };
    if (norm.length > p.norm.length && (norm.startsWith(p.norm) || norm.endsWith(p.norm))) {
      return { level: "risky", match: p.name, reason: `"${p.name}" plus ${norm.length - p.norm.length} letter(s)` };
    }
  }
  return { level: "ok" };
}
