import type { SuggestOptions } from "./types.js";

const STOPWORDS = new Set(
  "a an the and or for to of with without your my our in on at by from into any all that this is are be it its as easy simple fast tiny small quick quickly reliably reliable better best tool tools library lib package app apps cli using use via new".split(" "),
);

/** Short, brandable alternatives for common developer words. */
const SYNONYMS: Record<string, string[]> = {
  send: ["ship", "post", "relay"],
  webhook: ["hook"],
  check: ["scan", "vet", "probe"],
  find: ["seek", "scout"],
  search: ["seek", "find"],
  name: ["dub", "tag"],
  names: ["dub", "tag"],
  image: ["pic", "img"],
  compress: ["squish", "shrink"],
  test: ["probe", "spec"],
  log: ["trace"],
  logs: ["trace"],
  secret: ["vault", "key"],
  secrets: ["vault", "key"],
  cache: ["stash"],
  queue: ["line"],
  deploy: ["ship", "launch"],
  build: ["forge", "make"],
  generate: ["gen", "spark"],
  generator: ["gen", "spark"],
  config: ["conf"],
  review: ["lens"],
  monitor: ["watch", "pulse"],
  track: ["trace"],
  merge: ["knit", "weave"],
  diff: ["delta"],
  snippet: ["snip"],
  snippets: ["snip"],
  document: ["doc"],
  documentation: ["doc", "docs"],
  database: ["db"],
  api: ["api"],
  email: ["mail"],
  message: ["msg", "note"],
  schedule: ["cron", "timer"],
  validate: ["vet", "guard"],
  protect: ["guard", "shield"],
  security: ["guard", "shield"],
  duplicate: ["twin", "dupe"],
  retry: ["again"],
};

const SUFFIXES = ["ly", "r", "kit", "fly", "io", "ify"];
const VOWELS = /[aeiouy]/;

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  return word;
}

export function keywords(description: string): string[] {
  const words = description.toLowerCase().match(/[a-z]+/g) ?? [];
  const out: string[] = [];
  for (const raw of words) {
    if (STOPWORDS.has(raw) || raw.length < 2) continue;
    const word = SYNONYMS[raw] ? raw : stem(raw);
    if (!out.includes(word)) out.push(word);
  }
  return out;
}

/** 0-1: penalizes long consonant or vowel runs and lopsided vowel ratios. */
export function pronounceability(name: string): number {
  const letters = name.replace(/[^a-z]/g, "");
  if (!letters) return 0;
  let score = 1;
  const consonantRuns = letters.match(/[^aeiouy]{3,}/g) ?? [];
  const vowelRuns = letters.match(/[aeiou]{3,}/g) ?? [];
  score -= consonantRuns.reduce((s, r) => s + 0.2 * (r.length - 2), 0);
  score -= vowelRuns.length * 0.2;
  const ratio = (letters.match(/[aeiouy]/g)?.length ?? 0) / letters.length;
  if (ratio < 0.2 || ratio > 0.65) score -= 0.3;
  return Math.max(0, Math.min(1, score));
}

/** Shorten long words to a syllable-ish prefix of 4-5 letters: "monitor" -> "monit", "webhook" -> "webh"... only kept when readable. */
function clip(word: string): string | undefined {
  if (word.length <= 6) return undefined;
  const cut = /^[^aeiouy]*[aeiouy]+[^aeiouy]+/.exec(word)?.[0];
  if (!cut || cut.length < 4 || cut.length > 5) return undefined;
  return cut;
}

/** Candidate names from a description, best first. Deterministic for a given description. */
export function suggest(description: string, options: SuggestOptions = {}): string[] {
  const { count = 20, minLength = 4, maxLength = 10 } = options;
  const keys = keywords(description);
  if (!keys.length) return [];

  // Each keyword forms a group with its synonyms; blends only combine different groups (no "imageimg").
  const bases: Array<{ word: string; group: number }> = [];
  keys.forEach((k, group) => {
    for (const w of [k, ...(SYNONYMS[k] ?? []), clip(k)]) {
      if (w && !bases.some((b) => b.word === w)) bases.push({ word: w, group });
    }
  });

  const scored = new Map<string, number>();
  const add = (name: string, bonus: number) => {
    if (name.length < minLength || name.length > maxLength || !/^[a-z][a-z0-9]*$/.test(name)) return;
    const quality = pronounceability(name) * 2 + bonus - Math.abs(name.length - 7) * 0.08;
    if ((scored.get(name) ?? -Infinity) < quality) scored.set(name, quality);
  };

  for (const { word: a, group } of bases) {
    add(a, 0.2);
    for (const s of SUFFIXES) add(a.endsWith(s[0]!) && s.length === 1 ? a : a + s, 0.3);
    for (const b of bases) if (b.group !== group && !b.word.startsWith(a) && !a.startsWith(b.word)) add(a + b.word, 1);
    if (a.length >= 5) {
      const dropped = a[0] + a.slice(1).replace(new RegExp(VOWELS.source, "g"), "");
      if (dropped.length >= 3) add(dropped, -0.2);
    }
  }

  return [...scored]
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, count)
    .map(([name]) => name);
}
