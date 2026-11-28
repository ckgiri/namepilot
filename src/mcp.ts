import { formatReports } from "./format.js";
import { suggest } from "./generate.js";
import { check, find } from "./pilot.js";
import type { CheckOptions, Target } from "./types.js";

declare const __VERSION__: string;
const VERSION = typeof __VERSION__ !== "undefined" ? __VERSION__ : "dev";
const PROTOCOL = "2025-06-18";

const targetsSchema = {
  type: "array",
  items: { type: "string", enum: ["npm", "github", "pypi", "crates"] },
  description: "Platforms to check besides domains. Default: github, npm, pypi.",
};
const tldsSchema = { type: "array", items: { type: "string" }, description: 'Domain TLDs to check, e.g. ["com", "dev"]. Default: com, dev.' };

export const TOOLS = [
  {
    name: "check_names",
    description:
      "Check whether names are free as domains, on GitHub and in package registries (PyPI, crates.io, npm), including look-alike rules such as npm's 'too similar' check. Use before naming a project, product, repo or package.",
    inputSchema: {
      type: "object",
      properties: { names: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 50 }, targets: targetsSchema, tlds: tldsSchema },
      required: ["names"],
    },
  },
  {
    name: "suggest_names",
    description: "Generate short project or package names from a description, check their availability and rank them best first.",
    inputSchema: {
      type: "object",
      properties: {
        description: { type: "string", description: "What the project does, e.g. 'send webhooks reliably'." },
        count: { type: "number", description: "How many names. Default 15, max 40." },
        check: { type: "boolean", description: "Check availability. Default true; false only generates." },
        targets: targetsSchema,
        tlds: tldsSchema,
      },
      required: ["description"],
    },
  },
];

interface Request {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type Reply = { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

function options(args: Record<string, unknown>, base: CheckOptions): CheckOptions {
  return {
    ...base,
    targets: Array.isArray(args.targets) ? (args.targets as Target[]) : base.targets,
    tlds: Array.isArray(args.tlds) ? (args.tlds as string[]) : base.tlds,
  };
}

async function callTool(name: string, args: Record<string, unknown>, base: CheckOptions) {
  if (name === "check_names") {
    const names = (Array.isArray(args.names) ? args.names : []).filter((n): n is string => typeof n === "string").slice(0, 50);
    if (!names.length) throw new Error("names must be a non-empty array of strings");
    const reports = await check(names, options(args, base));
    return { content: [{ type: "text", text: formatReports(reports, "markdown") }], structuredContent: { reports } };
  }
  if (name === "suggest_names") {
    if (typeof args.description !== "string" || !args.description.trim()) throw new Error("description is required");
    const count = Math.min(40, Math.max(1, Number(args.count) || 15));
    if (args.check === false) {
      const names = suggest(args.description, { count });
      return { content: [{ type: "text", text: names.join("\n") || "No names: try a more specific description." }], structuredContent: { names } };
    }
    const reports = await find(args.description, { ...options(args, base), count });
    return { content: [{ type: "text", text: formatReports(reports, "markdown") }], structuredContent: { reports } };
  }
  throw new Error(`Unknown tool: ${name}`);
}

/** Handle one JSON-RPC message. Returns undefined for notifications. */
export async function handleMessage(message: Request, base: CheckOptions = {}): Promise<Reply | undefined> {
  const id = message.id ?? null;
  const isNotification = message.id === undefined;
  try {
    switch (message.method) {
      case "initialize": {
        const requested = message.params?.protocolVersion;
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: typeof requested === "string" ? requested : PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: { name: "namepilot", version: VERSION },
          },
        };
      }
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
      case "tools/call": {
        const params = message.params ?? {};
        try {
          const result = await callTool(String(params.name), (params.arguments as Record<string, unknown>) ?? {}, base);
          return { jsonrpc: "2.0", id, result };
        } catch (error) {
          return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: (error as Error).message }], isError: true } };
        }
      }
      default:
        if (isNotification) return undefined;
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${message.method}` } };
    }
  } catch (error) {
    return isNotification ? undefined : { jsonrpc: "2.0", id, error: { code: -32603, message: (error as Error).message } };
  }
}

/** MCP server over stdio: newline-delimited JSON-RPC on stdin/stdout, logs on stderr. */
export function serveStdio(base: CheckOptions = {}, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Promise<void> {
  return new Promise((done) => {
    let buffer = "";
    const pending = new Set<Promise<void>>();
    const send = (reply: Reply | undefined): void => {
      if (reply) output.write(`${JSON.stringify(reply)}\n`);
    };
    input.setEncoding("utf8");
    input.on("data", (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let message: Request;
        try {
          message = JSON.parse(line) as Request;
        } catch {
          send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
          continue;
        }
        const task = handleMessage(message, base).then(send);
        pending.add(task);
        void task.finally(() => pending.delete(task));
      }
    });
    input.on("end", () => void Promise.all(pending).then(() => done()));
  });
}
