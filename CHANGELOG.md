# Changelog

## 1.0.0

- First release (phase 1).
- `namepilot "<description>"`: generate, check and rank names.
- `namepilot check <names>`: availability as domains (RDAP), on GitHub and in package registries (npm, PyPI, crates.io). Every platform is optional.
- "Available" means free everywhere checked; scoring weighs domains, GitHub and registries evenly.
- Flags npm's "too similar" publish rule against the 1,000 most-downloaded packages.
- `namepilot suggest`: offline name generation.
- `namepilot mcp`: MCP server with `check_names` and `suggest_names`.
- Table, Markdown and JSON output. `--strict` for CI.
