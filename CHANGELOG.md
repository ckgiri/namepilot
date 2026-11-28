# Changelog

## 1.0.0

- First release (phase 1).
- `namepilot "<description>"`: generate, check and rank names.
- `namepilot check <names>`: availability on npm, GitHub, PyPI, crates.io and domains (RDAP).
- Predicts npm's "too similar" publish rule against the 1,000 most-downloaded packages.
- `namepilot suggest`: offline name generation.
- `namepilot mcp`: MCP server with `check_names` and `suggest_names`.
- Table, Markdown and JSON output. `--strict` for CI.
