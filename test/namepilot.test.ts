import { describe, expect, test } from "vitest";
import { PassThrough } from "node:stream";
import { check, editDistance, find, formatReports, handleMessage, keywords, npmNameProblem, pronounceability, serveStdio, similarRisk, suggest } from "../src/index.js";
import { runCli } from "../src/run.js";

/** Fake network: URLs containing a taken name return 200, rate-limit markers return 403, everything else 404. */
function fakeFetch(taken: string[], options: { rateLimited?: boolean } = {}) {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (options.rateLimited && url.includes("api.github.com")) return new Response("{}", { status: 403 });
    const hit = taken.some((name) => url.endsWith(`/${name}`) || url.includes(`/${name}/`) || url.includes(`/${name}.`));
    return new Response("{}", { status: hit ? 200 : 404 });
  }) as typeof fetch;
  return { impl, calls };
}

describe("similarity (npm's 'too similar' rule)", () => {
  test("blocks punctuation variants of popular packages", () => {
    expect(similarRisk("ch-alk")).toMatchObject({ level: "blocked", match: "chalk" });
    expect(similarRisk("lo.dash")).toMatchObject({ level: "blocked", match: "lodash" });
  });
  test("flags names that look like popular packages", () => {
    expect(similarRisk("oncely")).toMatchObject({ level: "risky", match: "once" }); // the real rejection that motivated this
    expect(similarRisk("chalkk")).toMatchObject({ level: "risky", match: "chalk" });
  });
  test("passes distinct names", () => {
    expect(similarRisk("twiceless").level).toBe("ok");
    expect(similarRisk("hooksend").level).toBe("ok");
    expect(similarRisk("@acme/chalk").level).toBe("ok");
  });
  test("edit distance", () => {
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("same", "same")).toBe(0);
  });
});

describe("generation", () => {
  test("keywords drop filler and stem plurals", () => {
    expect(keywords("Send webhooks reliably to any endpoint")).toEqual(["send", "webhook", "endpoint"]);
  });
  test("suggestions are short, valid, deterministic and include blends", () => {
    const names = suggest("send webhooks reliably", { count: 30 });
    expect(names.length).toBeGreaterThan(10);
    expect(names).toEqual(suggest("send webhooks reliably", { count: 30 }));
    for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9]{3,9}$/);
    expect(names).toEqual(expect.arrayContaining(["hooksend"]));
  });
  test("pronounceability prefers sayable names", () => {
    expect(pronounceability("hooksend")).toBeGreaterThan(pronounceability("hkbxqz"));
  });
  test("empty description gives nothing", () => {
    expect(suggest("the and of")).toEqual([]);
  });
});

describe("checking", () => {
  test("checks every target and scores free names highest", async () => {
    const { impl, calls } = fakeFetch(["taken", "twiceless.com"]);
    const [partly, taken, free] = await check(["twiceless", "taken", "freeone"], { fetch: impl, githubToken: "t" });
    expect(partly).toMatchObject({ name: "twiceless", npm: { status: "free" }, github: { status: "free" }, pypi: { status: "free" } });
    expect(partly!.domains.com!.status).toBe("taken");
    expect(partly!.domains.dev!.status).toBe("free");
    expect(partly!.available).toBe(false); // the .com is taken, so it is not free everywhere
    expect(free!.available).toBe(true);
    expect(taken).toMatchObject({ available: false, npm: { status: "taken" } });
    expect(free!.score).toBeGreaterThan(partly!.score);
    expect(partly!.score).toBeGreaterThan(taken!.score);
    expect(calls).toContain("https://pubapi.registry.google/rdap/domain/twiceless.dev");
    expect(calls).toContain("https://rdap.verisign.com/com/v1/domain/twiceless.com");
  });

  test("a risky name is still checked but marked", async () => {
    const [r] = await check(["oncely"], { fetch: fakeFetch([]).impl, tlds: [], targets: ["npm"] });
    expect(r).toMatchObject({ npm: { status: "free" }, similar: { level: "risky" }, available: true });
    expect(r!.github).toBeUndefined();
  });

  test("npm is optional: check only domains and GitHub", async () => {
    const { impl, calls } = fakeFetch([]);
    const [r] = await check(["brandname"], { fetch: impl, targets: ["github"], tlds: ["com"], githubToken: "t" });
    expect(r).toMatchObject({ available: true, github: { status: "free" }, domains: { com: { status: "free" } } });
    expect(r!.npm).toBeUndefined();
    expect(r!.similar).toBeUndefined();
    expect(calls.some((u) => u.includes("registry.npmjs.org"))).toBe(false);
    expect(formatReports([r!], "table")).toMatch(/name\s+\.com\s+github\s+score/);
  });

  test("invalid names and rate limits are reported, not thrown", async () => {
    const [r] = await check(["Bad_Name"], { fetch: fakeFetch([], { rateLimited: true }).impl, githubToken: "" });
    expect(r!.npm!.status).toBe("invalid");
    expect(r!.github!.status).toBe("invalid");
    const [s] = await check(["okname"], { fetch: fakeFetch([], { rateLimited: true }).impl, githubToken: "" });
    expect(s!.github).toEqual({ status: "unknown", detail: "rate limited, set GITHUB_TOKEN" });
    expect(npmNameProblem("UPPER")).toMatch(/lowercase/);
  });

  test("network errors become unknown", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    let attempts = 0;
    const counting = (async (...args: Parameters<typeof fetch>) => {
      attempts++;
      return failing(...args);
    }) as typeof fetch;
    const [r] = await check(["x1y2"], { fetch: counting, tlds: [], targets: ["npm"], retryDelayMs: 1 });
    expect(r!.npm).toEqual({ status: "unknown", detail: "network error: offline" });
    expect(attempts).toBe(2); // retried once
  });

  test("find ranks generated names", async () => {
    const reports = await find("send webhooks", { fetch: fakeFetch(["hook"]).impl, count: 8, tlds: [] });
    expect(reports).toHaveLength(8);
    expect(reports[0]!.score).toBeGreaterThanOrEqual(reports.at(-1)!.score);
  });

  test("table and markdown output", async () => {
    const reports = await check(["twiceless", "oncely"], { fetch: fakeFetch([]).impl, githubToken: "t" });
    const table = formatReports(reports, "table");
    expect(table).toMatch(/name\s+\.com\s+\.dev\s+github\s+npm\s+similar\s+pypi\s+score/);
    expect(table).toMatch(/oncely: npm will likely reject it/);
    expect(formatReports(reports, "markdown")).toMatch(/^\| name \| \.com \| \.dev \| github \| npm \|/);
  });
});

describe("MCP server", () => {
  test("initialize, list and call tools", async () => {
    const base = { fetch: fakeFetch(["taken"]).impl, githubToken: "t", tlds: [] };
    const init = await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }, base);
    expect(init).toMatchObject({ id: 1, result: { protocolVersion: "2025-06-18", serverInfo: { name: "namepilot" }, capabilities: { tools: {} } } });
    expect(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, base)).toBeUndefined();

    const list = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" }, base);
    expect((list!.result as { tools: Array<{ name: string }> }).tools.map((t) => t.name)).toEqual(["check_names", "suggest_names"]);

    const call = await handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "check_names", arguments: { names: ["taken", "freeone"] } } }, base);
    const result = call!.result as { content: Array<{ text: string }>; structuredContent: { reports: Array<{ name: string; available: boolean }> } };
    expect(result.structuredContent.reports.map((r) => [r.name, r.available])).toEqual([["taken", false], ["freeone", true]]);
    expect(result.content[0]!.text).toMatch(/\| taken \| ✗ \|/);

    const offline = await handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "suggest_names", arguments: { description: "compress images", check: false, count: 5 } } }, base);
    expect((offline!.result as { structuredContent: { names: string[] } }).structuredContent.names).toHaveLength(5);

    const bad = await handleMessage({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "check_names", arguments: {} } }, base);
    expect(bad!.result).toMatchObject({ isError: true });
    expect(await handleMessage({ jsonrpc: "2.0", id: 6, method: "nope" }, base)).toMatchObject({ error: { code: -32601 } });
  });

  test("stdio transport", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let out = "";
    output.on("data", (c) => (out += c));
    const done = serveStdio({ fetch: fakeFetch([]).impl }, input, output);
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })}\nnot json\n`);
    input.end();
    await done;
    const lines = out.trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toEqual(expect.arrayContaining([{ jsonrpc: "2.0", id: 1, result: {} }, expect.objectContaining({ error: expect.objectContaining({ code: -32700 }) })]));
  });
});

describe("CLI", () => {
  async function cli(args: string[], taken: string[] = []) {
    let stdout = "";
    let stderr = "";
    const code = await runCli(args, { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), fetch: fakeFetch(taken).impl });
    return { code, stdout, stderr };
  }

  test("help, suggest, check, strict and errors", async () => {
    expect((await cli([])).stdout).toMatch(/Usage/);
    expect((await cli(["suggest", "send", "webhooks"])).stdout.split("\n").length).toBeGreaterThan(5);

    const checked = await cli(["check", "freeone", "taken", "--tlds", "none", "--targets", "npm"], ["taken"]);
    expect(checked.code).toBe(0);
    expect(checked.stdout).toMatch(/freeone\s+✓/);
    expect((await cli(["check", "taken", "--strict", "--tlds", "none"], ["taken"])).code).toBe(1);

    const json = JSON.parse((await cli(["check", "freeone", "--format", "json", "--tlds", "dev"])).stdout);
    expect(json[0]).toMatchObject({ name: "freeone", available: true });

    const found = await cli(["send", "webhooks", "--count", "5", "--tlds", "none", "--only-free"], ["hooksend"]);
    expect(found.stdout).toMatch(/namepilot · "send webhooks" · 5 names/);
    expect(found.stdout).not.toMatch(/hooksend/);

    expect((await cli(["check"])).code).toBe(2);
    expect((await cli(["check", "x", "--targets", "gitlab"])).stderr).toMatch(/Unknown target "gitlab"/);
    expect((await cli(["x", "--count", "0"])).stderr).toMatch(/--count/);
  });
});
