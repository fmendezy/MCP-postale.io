import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { PostaleApiError, PostaleClient } from "./client.js";

const paginationShape = {
  query: z.string().optional().describe("Search query to filter results"),
  page: z.number().int().min(1).optional().describe("Page number (starts at 1)"),
  paging: z.number().int().min(1).max(25).optional().describe("Items per page (maximum 25)"),
};

const dateShape = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in ISO 8601 format (YYYY-MM-DD)")
  .describe("Date in ISO 8601 format (YYYY-MM-DD)");

const confirmShape = z
  .literal(true)
  .describe("Must be explicitly set to true to confirm this destructive, irreversible operation");

function ok(data: unknown, note?: string): CallToolResult {
  const text = data === null || data === undefined ? (note ?? "OK") : JSON.stringify(data, null, 2);
  return { content: [{ type: "text", text }] };
}

function fail(error: unknown): CallToolResult {
  let text: string;
  if (error instanceof PostaleApiError) {
    const hints: Record<number, string> = {
      401: "Authentication failed. Check that POSTALE_API_KEY is valid and that your postale.io plan includes API access.",
      403: "Forbidden. Your API key does not allow this operation, or a plan/domain limit blocks it.",
      404: "Not found. Check that the domain/mailbox/alias exists and is spelled exactly right.",
      400: "Invalid request. Check the submitted fields against the error details below.",
    };
    const hint = hints[error.status];
    text = `${error.message}${hint ? `\nHint: ${hint}` : ""}`;
  } else {
    text = error instanceof Error ? error.message : String(error);
  }
  return { content: [{ type: "text", text }], isError: true };
}

/** Strip undefined values so PATCH bodies only contain the fields the caller set. */
function compact<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

export function registerTools(server: McpServer, client: PostaleClient): void {
  const run = async (fn: () => Promise<CallToolResult>): Promise<CallToolResult> => {
    try {
      return await fn();
    } catch (error) {
      return fail(error);
    }
  };

  // ---------------------------------------------------------------- Domains

  server.registerTool(
    "list_domains",
    {
      title: "List domains",
      description:
        "List all domains in the postale.io account, with pagination (max 25 per page) and optional search query. Returns page info (page, lastPage, totalCount) plus domain objects.",
      inputSchema: paginationShape,
    },
    ({ query, page, paging }) =>
      run(async () => ok(await client.request("GET", "/api/v1/domains", { query: { query, page, paging } }))),
  );

  server.registerTool(
    "get_domain",
    {
      title: "Get domain",
      description:
        "Get a single domain's info: catch-all address, forward domain, mailbox/alias/storage limits, creation and update dates.",
      inputSchema: { name: z.string().describe("The domain name, e.g. example.com") },
    },
    ({ name }) => run(async () => ok(await client.request("GET", `/api/v1/domains/${encodeURIComponent(name)}`))),
  );

  server.registerTool(
    "create_domain",
    {
      title: "Create domain",
      description:
        "Add a domain to the postale.io account. Ownership is verified either via MX records already pointing to postale.io (verification='mx', default) or via a DNS TXT record (verification='txt'; get the record value first with get_domain_dns_record record='verification'). Optional limits are subject to your plan.",
      inputSchema: {
        name: z.string().describe("The domain name to add, e.g. example.com"),
        verification: z
          .enum(["mx", "txt"])
          .optional()
          .describe("Verification method: 'mx' (MX records must already point to postale.io) or 'txt' (DNS TXT record). Default: mx"),
        forwardDomain: z.string().optional().describe("Forward domain name (omit for no forward)"),
        mailboxLimit: z.number().int().min(0).optional().describe("Max number of mailboxes for the domain"),
        aliasLimit: z.number().int().min(0).optional().describe("Max number of aliases for the domain"),
        mailboxStorageLimit: z.number().int().min(0).optional().describe("Storage limit per mailbox, in gigabytes"),
        totalStorageLimit: z.number().int().min(0).optional().describe("Total storage limit for the domain, in gigabytes"),
      },
    },
    ({ verification, ...body }) =>
      run(async () => {
        const path = verification === "txt" ? "/api/v1/domains/txt" : "/api/v1/domains";
        return ok(await client.request("POST", path, { body: compact(body) }), "Domain created");
      }),
  );

  server.registerTool(
    "update_domain",
    {
      title: "Update domain",
      description:
        "Update a domain's settings: catch-all address, forward domain, and mailbox/alias/storage limits. Only the provided fields are changed.",
      inputSchema: {
        name: z.string().describe("The domain name"),
        catchAllAddress: z.string().nullable().optional().describe("Catch-all email address (null to remove the catch-all)"),
        forwardDomain: z.string().nullable().optional().describe("Forward domain name (null to remove the forward)"),
        mailboxLimit: z.number().int().min(0).nullable().optional().describe("Max mailboxes (null for no limit)"),
        aliasLimit: z.number().int().min(0).nullable().optional().describe("Max aliases (null for no limit)"),
        mailboxStorageLimit: z.number().int().min(0).nullable().optional().describe("Per-mailbox storage limit in GB (null for no limit)"),
        totalStorageLimit: z.number().int().min(0).nullable().optional().describe("Total storage limit in GB (null for no limit)"),
      },
    },
    ({ name, ...body }) =>
      run(async () =>
        ok(
          await client.request("PATCH", `/api/v1/domains/${encodeURIComponent(name)}`, { body: compact(body) }),
          `Domain ${name} updated`,
        ),
      ),
  );

  server.registerTool(
    "delete_domain",
    {
      title: "Delete domain",
      description:
        "PERMANENTLY delete a domain and ALL of its mailboxes, including every stored email. This cannot be undone. Requires confirm=true.",
      inputSchema: { name: z.string().describe("The domain name to delete"), confirm: confirmShape },
    },
    ({ name }) =>
      run(async () =>
        ok(await client.request("DELETE", `/api/v1/domains/${encodeURIComponent(name)}`), `Domain ${name} deleted`),
      ),
  );

  server.registerTool(
    "get_domain_dns_record",
    {
      title: "Get suggested DNS record",
      description:
        "Get a suggested DNS record for a domain, including the currently found value(s) so you can check whether DNS is configured correctly. Record types: 'mx' (mail routing), 'verification' (TXT record for adding the domain via TXT verification), 'dkim' (TXT, requires DKIM keys to exist), 'spf' (TXT), 'dmarc' (TXT), 'autoconfig' (CNAME, Thunderbird autoconfiguration), 'autodiscover' (CNAME, Outlook autodiscover).",
      inputSchema: {
        name: z.string().describe("The domain name"),
        record: z
          .enum(["mx", "verification", "dkim", "spf", "dmarc", "autoconfig", "autodiscover"])
          .describe("Which DNS record to fetch"),
      },
    },
    ({ name, record }) =>
      run(async () => {
        const paths: Record<string, string> = {
          mx: "dns/mx",
          verification: "dns/txt/verification",
          dkim: "dns/txt/dkim",
          spf: "dns/txt/spf",
          dmarc: "dns/txt/dmarc",
          autoconfig: "dns/cname/autoconfig",
          autodiscover: "dns/cname/autodiscover",
        };
        return ok(await client.request("GET", `/api/v1/domains/${encodeURIComponent(name)}/${paths[record]}`));
      }),
  );

  server.registerTool(
    "get_domain_dkim",
    {
      title: "Get DKIM keys",
      description: "Get the DKIM key pair (selector, public and private key) of a domain. Returns 404 if the domain has no DKIM keys.",
      inputSchema: { name: z.string().describe("The domain name") },
    },
    ({ name }) => run(async () => ok(await client.request("GET", `/api/v1/domains/${encodeURIComponent(name)}/dkim`))),
  );

  server.registerTool(
    "generate_domain_dkim",
    {
      title: "Generate DKIM keys",
      description:
        "Have postale.io generate a fresh DKIM key pair for a domain. After generating, publish the DNS record from get_domain_dns_record record='dkim'. Note: this replaces any existing keys.",
      inputSchema: { name: z.string().describe("The domain name") },
    },
    ({ name }) =>
      run(async () => ok(await client.request("PUT", `/api/v1/domains/${encodeURIComponent(name)}/dkim`), "DKIM keys generated")),
  );

  server.registerTool(
    "set_domain_dkim",
    {
      title: "Set DKIM keys",
      description:
        "Install a specific DKIM key pair (bring your own keys) for a domain, e.g. when migrating from another provider without changing DNS.",
      inputSchema: {
        name: z.string().describe("The domain name"),
        selector: z.string().describe("DKIM selector"),
        private: z.string().describe("DKIM private key (PEM)"),
        public: z.string().describe("DKIM public key"),
      },
    },
    ({ name, ...body }) =>
      run(async () =>
        ok(await client.request("POST", `/api/v1/domains/${encodeURIComponent(name)}/dkim`, { body }), "DKIM keys installed"),
      ),
  );

  server.registerTool(
    "delete_domain_dkim",
    {
      title: "Delete DKIM keys",
      description: "Remove the DKIM keys of a domain. Outgoing email will no longer be DKIM-signed. Requires confirm=true.",
      inputSchema: { name: z.string().describe("The domain name"), confirm: confirmShape },
    },
    ({ name }) =>
      run(async () =>
        ok(await client.request("DELETE", `/api/v1/domains/${encodeURIComponent(name)}/dkim`), `DKIM keys removed for ${name}`),
      ),
  );

  server.registerTool(
    "get_domain_brand",
    {
      title: "Get domain branding",
      description:
        "Get the white-label branding of a domain: brand name, logo URLs, favicon, support URL, admin URL visibility and webmail/admin styles.",
      inputSchema: { name: z.string().describe("The domain name") },
    },
    ({ name }) => run(async () => ok(await client.request("GET", `/api/v1/domains/${encodeURIComponent(name)}/brand`))),
  );

  server.registerTool(
    "update_domain_brand",
    {
      title: "Update domain branding",
      description:
        "Update the white-label branding of a domain. Only provided fields are changed. darkLogoUrl/menuLogoUrl/faviconUrl require logoUrl to be set. Styles accept login page gradient colors and custom CSS; adminStyle additionally accepts colorPrimary/colorSecondary.",
      inputSchema: {
        name: z.string().describe("The domain name"),
        brandName: z.string().nullable().optional().describe("Brand name (null for default, empty string for none)"),
        logoUrl: z.string().nullable().optional().describe("Logo URL (null for default)"),
        darkLogoUrl: z.string().nullable().optional().describe("Dark-mode logo URL (requires logoUrl)"),
        menuLogoUrl: z.string().nullable().optional().describe("Menu logo URL (requires logoUrl)"),
        faviconUrl: z.string().nullable().optional().describe("Favicon URL (requires logoUrl)"),
        supportUrl: z.string().nullable().optional().describe("Support URL (null for default, empty string for none)"),
        adminUrlVisible: z.boolean().optional().describe("Whether the admin URL is visible"),
        webmailStyle: z
          .object({
            loginPageColorGradientLeft: z.string().optional(),
            loginPageColorGradientRight: z.string().optional(),
            loginPageCSS: z.string().optional(),
          })
          .optional()
          .describe("Webmail login page style"),
        adminStyle: z
          .object({
            loginPageColorGradientLeft: z.string().optional(),
            loginPageColorGradientRight: z.string().optional(),
            loginPageCSS: z.string().optional(),
            colorPrimary: z.string().optional(),
            colorSecondary: z.string().optional(),
          })
          .optional()
          .describe("Admin panel style"),
      },
    },
    ({ name, brandName, ...rest }) =>
      run(async () =>
        ok(
          await client.request("PATCH", `/api/v1/domains/${encodeURIComponent(name)}/brand`, {
            body: compact({ name: brandName, ...rest }),
          }),
          `Branding updated for ${name}`,
        ),
      ),
  );

  server.registerTool(
    "get_domain_stats",
    {
      title: "Get domain email stats",
      description: "Get the number of incoming and outgoing emails per day for a domain over the last 30 days.",
      inputSchema: { name: z.string().describe("The domain name") },
    },
    ({ name }) => run(async () => ok(await client.request("GET", `/api/v1/domains/${encodeURIComponent(name)}/inout`))),
  );

  // -------------------------------------------------------------- Mailboxes

  server.registerTool(
    "list_mailboxes",
    {
      title: "List mailboxes",
      description:
        "List all mailboxes in the account across every domain, with pagination (max 25 per page) and optional search query. Returns address, name, disabled/admin flags, password strength and timestamps.",
      inputSchema: paginationShape,
    },
    ({ query, page, paging }) =>
      run(async () => ok(await client.request("GET", "/api/v1/mailboxes", { query: { query, page, paging } }))),
  );

  server.registerTool(
    "get_mailbox",
    {
      title: "Get mailbox",
      description:
        "Get a single mailbox's info: name, disabled status, admin roles, password strength (0=very weak … 4=very strong, null=unknown) and timestamps.",
      inputSchema: { address: z.string().describe("The full mailbox address, e.g. user@example.com") },
    },
    ({ address }) => run(async () => ok(await client.request("GET", `/api/v1/mailboxes/${encodeURIComponent(address)}`))),
  );

  server.registerTool(
    "create_mailbox",
    {
      title: "Create mailbox",
      description:
        "Create a mailbox. The domain part of the address must already exist in the account. domainAdmin grants administration of the mailbox's domain; fullAdmin grants administration of the whole account.",
      inputSchema: {
        address: z.string().describe("The full email address, e.g. user@example.com"),
        password: z.string().describe("The mailbox password"),
        name: z.string().optional().describe("Display name"),
        disabled: z.boolean().optional().describe("Create the mailbox disabled (default false)"),
        domainAdmin: z.boolean().optional().describe("Grant domain administrator role (default false)"),
        fullAdmin: z.boolean().optional().describe("Grant full account administrator role (default false)"),
      },
    },
    (body) => run(async () => ok(await client.request("POST", "/api/v1/mailboxes", { body: compact(body) }), "Mailbox created")),
  );

  server.registerTool(
    "update_mailbox",
    {
      title: "Update mailbox",
      description:
        "Update a mailbox: display name, password, disabled status, or admin roles. Only the provided fields are changed.",
      inputSchema: {
        address: z.string().describe("The full mailbox address"),
        name: z.string().optional().describe("Display name"),
        password: z.string().optional().describe("New password"),
        disabled: z.boolean().optional().describe("Disable (true) or enable (false) the mailbox"),
        domainAdmin: z.boolean().optional().describe("Grant or revoke domain administrator role"),
        fullAdmin: z.boolean().optional().describe("Grant or revoke full account administrator role"),
      },
    },
    ({ address, ...body }) =>
      run(async () =>
        ok(
          await client.request("PATCH", `/api/v1/mailboxes/${encodeURIComponent(address)}`, { body: compact(body) }),
          `Mailbox ${address} updated`,
        ),
      ),
  );

  server.registerTool(
    "delete_mailbox",
    {
      title: "Delete mailbox",
      description:
        "PERMANENTLY delete a mailbox and ALL of its data, including every stored email. This cannot be undone. Requires confirm=true.",
      inputSchema: { address: z.string().describe("The full mailbox address to delete"), confirm: confirmShape },
    },
    ({ address }) =>
      run(async () =>
        ok(await client.request("DELETE", `/api/v1/mailboxes/${encodeURIComponent(address)}`), `Mailbox ${address} deleted`),
      ),
  );

  server.registerTool(
    "get_mailbox_sieve",
    {
      title: "Get Sieve script",
      description: "Get the Sieve filtering script of a mailbox (server-side email filtering rules, RFC 5228).",
      inputSchema: { address: z.string().describe("The full mailbox address") },
    },
    ({ address }) =>
      run(async () => ok(await client.request("GET", `/api/v1/mailboxes/${encodeURIComponent(address)}/sieve`))),
  );

  server.registerTool(
    "update_mailbox_sieve",
    {
      title: "Update Sieve script",
      description:
        "Replace the Sieve filtering script of a mailbox (RFC 5228 syntax). The whole script is replaced, so fetch the current one first with get_mailbox_sieve if you only want to add rules.",
      inputSchema: {
        address: z.string().describe("The full mailbox address"),
        script: z.string().describe("The complete Sieve script"),
      },
    },
    ({ address, script }) =>
      run(async () =>
        ok(
          await client.request("PATCH", `/api/v1/mailboxes/${encodeURIComponent(address)}/sieve`, { body: { script } }),
          `Sieve script updated for ${address}`,
        ),
      ),
  );

  server.registerTool(
    "get_mailbox_quota",
    {
      title: "Get mailbox quota",
      description:
        "Get the quota of a mailbox: storage limit (GB), current storage usage (bytes) and number of emails stored.",
      inputSchema: { address: z.string().describe("The full mailbox address") },
    },
    ({ address }) =>
      run(async () => ok(await client.request("GET", `/api/v1/mailboxes/${encodeURIComponent(address)}/quota`))),
  );

  server.registerTool(
    "update_mailbox_quota",
    {
      title: "Update mailbox quota",
      description: "Set the storage limit of a mailbox, in gigabytes.",
      inputSchema: {
        address: z.string().describe("The full mailbox address"),
        storageLimit: z.number().int().min(0).describe("Storage limit in gigabytes"),
      },
    },
    ({ address, storageLimit }) =>
      run(async () =>
        ok(
          await client.request("PATCH", `/api/v1/mailboxes/${encodeURIComponent(address)}/quota`, { body: { storageLimit } }),
          `Quota updated for ${address}`,
        ),
      ),
  );

  server.registerTool(
    "get_mailbox_stats",
    {
      title: "Get mailbox email stats",
      description: "Get the number of incoming and outgoing emails per day for a mailbox over the last 30 days.",
      inputSchema: { address: z.string().describe("The full mailbox address") },
    },
    ({ address }) =>
      run(async () => ok(await client.request("GET", `/api/v1/mailboxes/${encodeURIComponent(address)}/inout`))),
  );

  // ---------------------------------------------------------------- Aliases

  server.registerTool(
    "list_aliases",
    {
      title: "List aliases",
      description:
        "List all aliases in the account, with pagination (max 25 per page) and optional search query. Each alias has an address and one or more redirect targets.",
      inputSchema: paginationShape,
    },
    ({ query, page, paging }) =>
      run(async () => ok(await client.request("GET", "/api/v1/aliases", { query: { query, page, paging } }))),
  );

  server.registerTool(
    "get_alias",
    {
      title: "Get alias",
      description: "Get a single alias: its address, display name, redirect targets and timestamps.",
      inputSchema: { address: z.string().describe("The full alias address, e.g. sales@example.com") },
    },
    ({ address }) => run(async () => ok(await client.request("GET", `/api/v1/aliases/${encodeURIComponent(address)}`))),
  );

  server.registerTool(
    "create_alias",
    {
      title: "Create alias",
      description:
        "Create an alias that redirects incoming email to one or more target addresses. The domain part of the alias address must already exist in the account.",
      inputSchema: {
        address: z.string().describe("The full alias address, e.g. sales@example.com"),
        redirectTo: z.array(z.string()).min(1).describe("Target email addresses the alias redirects to"),
        name: z.string().optional().describe("Display name"),
      },
    },
    (body) => run(async () => ok(await client.request("POST", "/api/v1/aliases", { body: compact(body) }), "Alias created")),
  );

  server.registerTool(
    "update_alias",
    {
      title: "Update alias",
      description:
        "Update an alias's display name and/or redirect targets. redirectTo replaces the full target list, so include every address that should remain.",
      inputSchema: {
        address: z.string().describe("The full alias address"),
        name: z.string().optional().describe("Display name"),
        redirectTo: z.array(z.string()).min(1).optional().describe("Complete new list of target email addresses"),
      },
    },
    ({ address, ...body }) =>
      run(async () =>
        ok(
          await client.request("PATCH", `/api/v1/aliases/${encodeURIComponent(address)}`, { body: compact(body) }),
          `Alias ${address} updated`,
        ),
      ),
  );

  server.registerTool(
    "delete_alias",
    {
      title: "Delete alias",
      description: "Delete an alias. Email sent to it will bounce afterwards. Requires confirm=true.",
      inputSchema: { address: z.string().describe("The full alias address to delete"), confirm: confirmShape },
    },
    ({ address }) =>
      run(async () =>
        ok(await client.request("DELETE", `/api/v1/aliases/${encodeURIComponent(address)}`), `Alias ${address} deleted`),
      ),
  );

  // ------------------------------------------------------------------- Logs

  server.registerTool(
    "list_email_logs",
    {
      title: "List email logs",
      description:
        "List email log records for a given date (delivery attempts in and out): timestamps, remote/local IPs and ports, authenticated user, from/to addresses, redirections and subject. Paginated (max 25 per page) with optional search query. Use the record's id with get_email_log_protocol for the full SMTP transcript.",
      inputSchema: { date: dateShape, ...paginationShape },
    },
    ({ date, query, page, paging }) =>
      run(async () =>
        ok(await client.request("GET", `/api/v1/logs/email/${encodeURIComponent(date)}`, { query: { query, page, paging } })),
      ),
  );

  server.registerTool(
    "get_email_log_protocol",
    {
      title: "Get email SMTP protocol log",
      description:
        "Get the raw SMTP/LMTP protocol transcript associated with an email log record — useful to diagnose delivery problems, rejections and bounces.",
      inputSchema: {
        date: dateShape,
        id: z.string().describe("Email log record ID (from list_email_logs)"),
      },
    },
    ({ date, id }) =>
      run(async () =>
        ok(await client.request("GET", `/api/v1/logs/email/${encodeURIComponent(date)}/${encodeURIComponent(id)}`)),
      ),
  );

  server.registerTool(
    "list_auth_logs",
    {
      title: "List authentication logs",
      description:
        "List authentication log records (IMAP/POP/SMTP/webmail logins) for a given date: timestamp, IP, email address and service. Paginated (max 25 per page) with optional search query. Useful for security audits and detecting unauthorized access.",
      inputSchema: { date: dateShape, ...paginationShape },
    },
    ({ date, query, page, paging }) =>
      run(async () =>
        ok(await client.request("GET", `/api/v1/logs/auth/${encodeURIComponent(date)}`, { query: { query, page, paging } })),
      ),
  );
}
