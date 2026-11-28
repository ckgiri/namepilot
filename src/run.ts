import { parseArgs } from "node:util";
import { formatReports, type OutputFormat } from "./format.js";
import { suggest } from "./generate.js";
import { serveStdio } from "./mcp.js";
import { check, DEFAULT_TLDS, find } from "./pilot.js";
import type { CheckOptions, Target } from "./types.js";

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ !== "undefined" ? __VERSION__ : "dev";

const HELP = `namepilot - find a project name that's free everywhere: domains, GitHub and package registries

Usage
  namepilot "<what it does>"          Suggest names, check them, rank them
  namepilot check <name> [name...]    Check names you already have
  namepilot suggest "<what it does>"  Only generate names, no network
  namepilot mcp                       Run as an MCP server (stdio)

Options
  --tlds <list>        Domains to check, comma-separated (default: ${DEFAULT_TLDS.join(",")}). "none" to skip
  --targets <list>     github,npm,pypi,crates (default: github,npm,pypi)
  --count <n>          How many names to suggest (default: 20)
  --min-length <n>     Shortest suggestion (default: 4)
  --max-length <n>     Longest suggestion (default: 10)
  --only-free          Show only names free everywhere checked
  --format <type>      table | markdown | json (default: table)
  --strict             check: exit 1 if any name is taken somewhere
  -h, --help           Show help
  -v, --version        Show version

Environment
  GITHUB_TOKEN         Raises GitHub's limit from 60 to 5,000 checks an hour

MCP (Claude Code, Cursor, OpenCode...)
  { "mcpServers": { "namepilot": { "command": "npx", "args": ["-y", "namepilot", "mcp"] } } }`;

export interface CliIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  fetch?: typeof fetch;
}

const defaultIO: CliIO = { stdout: (t) => console.log(t), stderr: (t) => console.error(t) };

const list = (value: string | undefined) => value?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

function positiveInt(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${flag} must be a positive whole number`);
  return n;
}

export async function runCli(argv: string[], io: CliIO = defaultIO): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        tlds: { type: "string" },
        targets: { type: "string" },
        count: { type: "string" },
        "min-length": { type: "string" },
        "max-length": { type: "string" },
        "only-free": { type: "boolean" },
        format: { type: "string" },
        strict: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
    if (values.help || positionals.length === 0) {
      io.stdout(HELP);
      return 0;
    }
    if (values.version) {
      io.stdout(VERSION);
      return 0;
    }

    const format = (values.format ?? "table") as OutputFormat;
    if (!["table", "markdown", "json"].includes(format)) throw new Error("--format must be table, markdown or json");
    const targets = list(values.targets) as Target[] | undefined;
    const bad = targets?.find((t) => !["npm", "github", "pypi", "crates"].includes(t));
    if (bad) throw new Error(`Unknown target "${bad}". Use npm, github, pypi or crates`);
    const tlds = values.tlds === undefined ? undefined : values.tlds === "none" ? [] : list(values.tlds);
    const options: CheckOptions = { targets, tlds, fetch: io.fetch };
    const sizes = {
      count: positiveInt(values.count, "--count"),
      minLength: positiveInt(values["min-length"], "--min-length"),
      maxLength: positiveInt(values["max-length"], "--max-length"),
    };

    const [command, ...rest] = positionals;
    if (command === "mcp") {
      await serveStdio(options);
      return 0;
    }
    if (command === "suggest") {
      const names = suggest(rest.join(" "), sizes);
      io.stdout(format === "json" ? JSON.stringify(names, null, 2) : names.join("\n") || "No names: try a more specific description.");
      return 0;
    }
    if (command === "check") {
      if (!rest.length) throw new Error("Give at least one name: namepilot check <name>");
      const reports = await check(rest, options);
      io.stdout(formatReports(values["only-free"] ? reports.filter((r) => r.available) : reports, format));
      return values.strict && reports.some((r) => !r.available) ? 1 : 0;
    }

    const description = positionals.join(" ");
    const reports = await find(description, { ...options, ...sizes });
    const shown = values["only-free"] ? reports.filter((r) => r.available) : reports;
    const header = `namepilot · "${description}" · ${reports.length} names · ${reports.filter((r) => r.available).length} free everywhere checked`;
    io.stdout(formatReports(shown, format, format === "json" ? undefined : header));
    return 0;
  } catch (error) {
    io.stderr(`namepilot: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
}
