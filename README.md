# namepilot

**Find a free name for your project.** namepilot generates short names from a description and checks them on npm, GitHub, PyPI and as domains in one command. It also predicts npm's undocumented "too similar to existing package" rule, so a name doesn't pass every check and then fail at `npm publish`.

```
$ npx namepilot "send webhooks reliably"

namepilot · "send webhooks reliably" · 20 names · 12 free on npm

  name      npm  similar  github  .com  .dev  pypi  score
  hookweb   ✓    ✓        ✓       ✗     ✓     ✓     88
  websend   ✓    ✓        ✓       ✗     ✓     ✓     88
  relayweb  ✓    ✓        ✓       ✗     ✓     ✓     84
  hooksend  ✗    ✓        ✓       ✗     ✓     ✓     20
  …

  ✓ free  ✗ taken  ? unknown  – not a valid name there  ⚠ looks like a popular npm package
```

```
$ npx namepilot check oncely websend --targets npm,pypi

  name     npm  similar  .com  .dev  pypi  score
  oncely   ✓    ⚠ once   ✗     ✓     ✗     72
  websend  ✓    ✓        ✗     ✓     ✓     88

  ! oncely: npm will likely reject it ("once" plus 2 letter(s))
```

`oncely` is free on npm, yet npm refuses to publish it as "too similar" to `once`. Most availability checkers stop at the 404 and get this wrong.

- **One command, every place that matters:** npm, GitHub users and orgs, PyPI, crates.io and any domain TLD.
- **Predicts npm's similarity rule:** punctuation variants (`ch-alk` → `chalk`) and look-alikes of the 1,000 most-downloaded packages.
- **Generates names** offline from a description: blends, short synonyms, clipped words and suffixes, ranked by how easy they are to say.
- **MCP server built in**, so Claude Code, Cursor or OpenCode can find and check names themselves.
- **Zero dependencies.** Uses public APIs only: npm registry, GitHub, PyPI, crates.io and RDAP for domains.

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
| `--targets npm,github,pypi,crates` | `npm,github,pypi` | Where to check. npm is always checked |
| `--count <n>` | `20` | Names to suggest |
| `--min-length` / `--max-length` | `4` / `10` | Length of suggestions |
| `--only-free` | | Only names free on npm |
| `--format table\|markdown\|json` | `table` | Output |
| `--strict` | | `check` exits 1 if any name is unavailable, for CI |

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
report.available;      // free on npm and not blocked by the similarity rule
report.similar.level;  // "ok" | "risky" | "blocked"

const ranked = await find("compress images in the browser", { count: 10 });
const names = suggest("send webhooks reliably"); // offline
```

## How accurate is it?

- **npm, GitHub, PyPI, crates.io:** exact. A 404 means free.
- **npm's similarity rule:** an estimate. npm doesn't document it. "Blocked" (same letters as a popular package once punctuation is removed) is near-certain. "Risky" (one letter away from, or a popular name plus up to two letters) usually fails. Less popular look-alikes can still trigger the rule.
- **Domains:** "likely free". No registration record exists, but premium or reserved names can still cost more or be unavailable.
- **Rate limits** show as `?`. Requests are retried once.

## License

MIT
