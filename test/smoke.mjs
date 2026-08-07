/**
 * Smoke test: starts the built server over stdio, performs the MCP
 * handshake, lists tools, and checks input validation on a destructive
 * tool. Does not require a real API key (uses a dummy one) and performs
 * no write operations against postale.io.
 *
 * Run with: npm test  (after npm run build)
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const server = spawn("node", [join(root, "dist/index.js")], {
  env: { ...process.env, POSTALE_API_KEY: "smoke-test-dummy-key" },
  stdio: ["pipe", "pipe", "inherit"],
});

let buffer = "";
const pending = new Map();
server.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 15000);
    server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}
function notify(method, params) {
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

let failures = 0;
function check(name, cond, detail = "") {
  if (cond) {
    console.log(`ok - ${name}`);
  } else {
    failures++;
    console.error(`FAIL - ${name} ${detail}`);
  }
}

try {
  const init = await request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "1.0.0" },
  });
  check("initialize", init.result?.serverInfo?.name === "postale", JSON.stringify(init));
  notify("notifications/initialized");

  const tools = await request("tools/list", {});
  const names = (tools.result?.tools ?? []).map((t) => t.name).sort();
  const expected = [
    "create_alias", "create_domain", "create_mailbox",
    "delete_alias", "delete_domain", "delete_domain_dkim", "delete_mailbox",
    "generate_domain_dkim",
    "get_alias", "get_domain", "get_domain_brand", "get_domain_dkim",
    "get_domain_dns_record", "get_domain_stats", "get_email_log_protocol",
    "get_mailbox", "get_mailbox_quota", "get_mailbox_sieve", "get_mailbox_stats",
    "list_aliases", "list_auth_logs", "list_domains", "list_email_logs", "list_mailboxes",
    "set_domain_dkim",
    "update_alias", "update_domain", "update_domain_brand",
    "update_mailbox", "update_mailbox_quota", "update_mailbox_sieve",
  ];
  check(`tools/list exposes ${expected.length} tools`, names.length === expected.length, `got ${names.length}: ${names.join(",")}`);
  check("tool names match", JSON.stringify(names) === JSON.stringify(expected),
    `missing: ${expected.filter((n) => !names.includes(n)).join(",")} extra: ${names.filter((n) => !expected.includes(n)).join(",")}`);
  const everyToolHasDescription = (tools.result?.tools ?? []).every((t) => t.description?.length > 20);
  check("every tool has a description", everyToolHasDescription);

  // Destructive tool must reject confirm !== true at the schema layer.
  const del = await request("tools/call", { name: "delete_domain", arguments: { name: "example.com", confirm: false } });
  const rejected = del.error !== undefined || del.result?.isError === true;
  check("delete_domain rejects confirm=false", rejected, JSON.stringify(del).slice(0, 300));

  // Invalid date format must be rejected before any network call.
  const badDate = await request("tools/call", { name: "list_email_logs", arguments: { date: "07-08-2026" } });
  const dateRejected = badDate.error !== undefined || badDate.result?.isError === true;
  check("list_email_logs rejects bad date format", dateRejected, JSON.stringify(badDate).slice(0, 300));

  // Live-ish check: with a dummy key the API should answer 401 and the tool
  // should surface it as a readable error (skipped gracefully if offline).
  const live = await request("tools/call", { name: "list_domains", arguments: {} });
  const text = live.result?.content?.[0]?.text ?? "";
  if (/Network error/.test(text)) {
    console.log("skip - live 401 check (no network)");
  } else {
    check("dummy key surfaces 401 with hint", live.result?.isError === true && /401/.test(text), text.slice(0, 200));
  }
} catch (error) {
  failures++;
  console.error("FAIL -", error.message);
} finally {
  server.kill();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll smoke checks passed");
