# llms-install.md — installation guide for AI agents

You are an AI agent installing the **postale-mcp** server so your user can manage their postale.io email hosting account. Follow these steps exactly.

## Prerequisites check

1. Verify Node.js ≥ 18: `node --version`. If missing or too old, install Node.js first (ask the user how they prefer to install it).
2. Ask the user for their **postale.io API key**. They can find it in the postale.io admin panel under **Account → API**. API access requires a plan that includes it. **Never** echo the key back in plain text or commit it to any repository.

## Install

**Preferred (no clone):** use `npx -y github:fmendezy/MCP-postale.io` directly as the server command in the client config below — npm builds the package automatically on first run. In that case set `<REPO-CMD>` = `npx` with args `["-y", "github:fmendezy/MCP-postale.io"]` and skip to "Register".

**From source:**

```bash
git clone https://github.com/fmendezy/MCP-postale.io.git
cd MCP-postale.io
npm install
```

`npm install` runs the build automatically (prepare script). Verify that `dist/index.js` exists. Optionally run `npm test` — all checks must pass (the last check performs a harmless unauthenticated request against postale.io; it is skipped when offline).

Record the absolute path to the repo; call it `<REPO>` below.

## Register with the user's MCP client

Detect which client the user is running (ask if unclear) and apply exactly one:

**Claude Code:**
```bash
claude mcp add postale --env POSTALE_API_KEY=<KEY> -- node <REPO>/dist/index.js
```

**Claude Desktop** — merge into `claude_desktop_config.json`:
```json
{"mcpServers": {"postale": {"command": "node", "args": ["<REPO>/dist/index.js"], "env": {"POSTALE_API_KEY": "<KEY>"}}}}
```

**OpenAI Codex CLI** — merge into `~/.codex/config.toml`:
```toml
[mcp_servers.postale]
command = "node"
args = ["<REPO>/dist/index.js"]

[mcp_servers.postale.env]
POSTALE_API_KEY = "<KEY>"
```

**Cursor** (`.cursor/mcp.json`) and **Windsurf** (`~/.codeium/windsurf/mcp_config.json`) use the same JSON shape as Claude Desktop.

When merging into an existing config file, preserve every existing entry.

## Verify

Restart the client or reload MCP servers, then call the `list_domains` tool with no arguments. A JSON paginator with a `results` array (even empty) means success. A 401 error means the API key is wrong or the plan lacks API access — re-check the key with the user.

## Usage rules for agents

- List tools are paginated at **max 25 items per page**; iterate `page` until `page == lastPage` when the user asks for "all" of something.
- `delete_domain`, `delete_mailbox`, `delete_alias` and `delete_domain_dkim` are **irreversible** and require the argument `confirm: true`. Always get explicit user confirmation before calling them — deleting a domain or mailbox destroys stored email.
- `update_mailbox_sieve` and the `redirectTo` field of `update_alias` **replace** the existing script/list entirely: read the current value first, merge, then write.
- Log tools take a `date` in `YYYY-MM-DD` format.
- Full parameter reference: [docs/TOOLS.md](docs/TOOLS.md).
