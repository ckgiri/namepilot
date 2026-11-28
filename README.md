# namepilot

**Find a name for your project that's free everywhere.** Describe what you're building and namepilot suggests short, sayable names, then checks each one where a project needs to live: domains, GitHub, and package registries like PyPI, crates.io and npm. One command, one table, ranked best first.

```
$ npx namepilot "plan trips with friends"

namepilot · "plan trips with friends" · 8 names · 0 free everywhere checked

  name        .com  .dev  github  npm  similar  pypi  score
  planfriend  ✗     ✓     ✓       ✓    ✓        ✓     68
  tripplan    ✗     ✓     ✗       ✓    ✓        ✓     54
  plankit     ✗     ✗     ✗       ✓    ✓        ✓     49
  tripfriend  ✗     ✓     ✗       ✓    ✓        ✓     49
  tripify     ✗     ✗     ✗       ✓    ✓        ✓     49
  plantrip    ✗     ✗     ✗       ✓    ✓        ✓     44
  tripkit     ✗     ✗     ✗       ✗    ✓        ✓     30
  planify     ✗     ✗     ✗       ✗    ✓        ✗     24

  ✓ free  ✗ taken  ? unknown  – not a valid name there  ⚠ npm may refuse it (too similar to a popular package)
```

Every short .com here is taken, which is normal for everyday words. `planfriend` is still free everywhere else: .dev, GitHub and the registries. To look past .com, check other domains with `--tlds dev,app,io`, or ask for more names with `--count 40`.

Only care about a domain and a GitHub name? Check just those:

```
$ npx namepilot check brandname --targets github --tlds com,io,app
```

- **Generates names** offline from a description: blends, short synonyms, clipped words and suffixes, ranked by how easy they are to say.
- **Checks every place a project lives:** any domain TLD (.com, .dev, .app…), GitHub users and orgs, and package registries (PyPI, crates.io, npm).
- **Catches hidden conflicts:** a name can look free and still clash. PyPI treats `my_tool`, `my.tool` and `my-tool` as the same name, GitHub names ignore case, and some registries refuse look-alikes of popular packages. namepilot checks the way each platform actually compares names.
- **MCP server built in**, so Claude Code, Cursor or OpenCode can find and check names themselves.
- **Zero dependencies.** Uses public APIs only: RDAP for domains, GitHub, and each registry's API.

## Usage

```bash
npx namepilot "what your project does"   # suggest, check and rank
npx namepilot check name1 name2          # check names you already have
npx namepilot suggest "what it does"     # only generate, no network
npx namepilot mcp                        # MCP server over stdio
```

| Option | Default | |
|---|---|---|
| `--tlds com,dev,app` | `com,dev` | Domains to check. `none` to skip |
| `--targets github,npm,pypi,crates` | `github,npm,pypi` | Platforms to check besides domains |
| `--count <n>` | `20` | Names to suggest |
| `--min-length` / `--max-length` | `4` / `10` | Length of suggestions |
| `--only-free` | | Only names free everywhere checked |
| `--format table\|markdown\|json` | `table` | Output |
| `--strict` | | `check` exits 1 if any name is taken somewhere, for CI |

Set `GITHUB_TOKEN` to raise GitHub's limit from 60 to 5,000 checks an hour.

## MCP

Add to your MCP client config (Claude Code, Cursor, OpenCode, Claude Desktop):

```json
{
  "mcpServers": {
    "namepilot": { "command": "npx", "args": ["-y", "namepilot", "mcp"] }
  }
}
```

Tools: `check_names` (names → availability) and `suggest_names` (description → ranked, checked names).

## API

```ts
import { check, find, suggest } from "namepilot";

const [report] = await check(["twiceless"], { tlds: ["dev"] });
report.available;       // free everywhere that was checked
report.domains.dev;     // { status: "free" | "taken" | "unknown" | "invalid" }
report.similar?.level;  // npm's similarity rule: "ok" | "risky" | "blocked"

const ranked = await find("compress images in the browser", { count: 10 });
const names = suggest("send webhooks reliably"); // offline
```

## How accurate is it?

- **GitHub, npm, PyPI, crates.io:** exact. A 404 means free.
- **Domains:** "likely free". No registration record exists, but premium or reserved names can still cost more or be unavailable.
- **npm's similarity rule:** an estimate. npm doesn't document it. "Blocked" (same letters as a popular package once punctuation is removed) is near-certain. "Risky" (one letter away from, or a popular name plus up to two letters) usually fails. Less popular look-alikes can still trigger the rule.
- **Rate limits** show as `?`. Requests are retried once.

## License

MIT
