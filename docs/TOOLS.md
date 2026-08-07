# Tool reference

Every tool maps to one or more endpoints of the [postale.io API v1](https://postale.io/api/doc). All responses are returned as pretty-printed JSON. API errors are surfaced with the HTTP status, the response body, and a hint (401 = bad key/no API access, 403 = forbidden or plan limit, 404 = object not found, 400 = invalid fields).

**Pagination:** every `list_*` tool accepts `query` (search string), `page` (default 1) and `paging` (items per page, **max 25** — enforced by the API).

**Destructive tools** (`delete_domain`, `delete_mailbox`, `delete_alias`, `delete_domain_dkim`) require `confirm: true`. Any other value is rejected before any network request is made.

---

## Domains

### `list_domains`
`GET /api/v1/domains` — All domains with paginator info (`page`, `paging`, `lastPage`, `totalCount`, `results`).

### `get_domain`
`GET /api/v1/domains/{name}` — One domain: `catchAllAddress`, `forwardDomain`, `mailboxLimit`, `aliasLimit`, `mailboxStorageLimit` (GB), `totalStorageLimit` (GB), `created`, `updated`. `null` limits mean "no limit (subject to plan)".
- `name` (string, required)

### `create_domain`
`POST /api/v1/domains` (MX verification) or `POST /api/v1/domains/txt` (TXT verification) — Add a domain to the account.
- `name` (string, required) — domain to add
- `verification` (`"mx"` | `"txt"`, default `"mx"`) — with `mx`, the domain's MX records must already point to postale.io; with `txt`, publish the TXT record from `get_domain_dns_record` with `record: "verification"` first
- `forwardDomain`, `mailboxLimit`, `aliasLimit`, `mailboxStorageLimit`, `totalStorageLimit` (optional)

Typical flow for a new domain:
1. `get_domain_dns_record` with `record: "verification"` → publish the TXT record
2. `create_domain` with `verification: "txt"`
3. `get_domain_dns_record` for `mx`, `spf`, `dmarc`, `autoconfig`, `autodiscover` → publish each
4. `generate_domain_dkim` → `get_domain_dns_record` with `record: "dkim"` → publish

### `update_domain`
`PATCH /api/v1/domains/{name}` — Only provided fields change. Pass `null` explicitly to clear `catchAllAddress`, `forwardDomain` or a limit.

### `delete_domain` ⚠️
`DELETE /api/v1/domains/{name}` — Deletes the domain **and all its mailboxes including stored email**. Irreversible. Requires `confirm: true`.

---

## DNS & DKIM

### `get_domain_dns_record`
One tool for all seven suggested-record endpoints. Returns `{host, type, suggested, found}` — `found` lists the values currently published in DNS, so comparing `suggested` vs `found` tells you whether DNS is correctly configured.
- `name` (string, required)
- `record` (required): `mx` · `verification` · `dkim` · `spf` · `dmarc` · `autoconfig` · `autodiscover`

`dkim` requires the domain to have DKIM keys; `verification` is the TXT record used by `create_domain` with `verification: "txt"`.

### `get_domain_dkim`
`GET /api/v1/domains/{name}/dkim` — Returns `{selector, private, public}`. 404 if no keys exist.

### `generate_domain_dkim`
`PUT /api/v1/domains/{name}/dkim` — postale.io generates a fresh key pair (replaces existing keys). Remember to publish the new DNS record afterwards.

### `set_domain_dkim`
`POST /api/v1/domains/{name}/dkim` — Install your own key pair (e.g. migrating from another provider).
- `name`, `selector`, `private` (PEM), `public` (all required)

### `delete_domain_dkim` ⚠️
`DELETE /api/v1/domains/{name}/dkim` — Outgoing mail stops being DKIM-signed. Requires `confirm: true`.

---

## Branding (white-label)

### `get_domain_brand`
`GET /api/v1/domains/{name}/brand` — Brand name, logo URLs, favicon, support URL, `adminUrlVisible`, `webmailStyle`, `adminStyle`.

### `update_domain_brand`
`PATCH /api/v1/domains/{name}/brand` — Only provided fields change.
- `brandName` (string|null) — brand name (`null` = default, `""` = none). Named `brandName` in this tool to avoid clashing with the domain `name`; sent to the API as `name`.
- `logoUrl` (string|null) — `null` = default. Required before `darkLogoUrl`, `menuLogoUrl` or `faviconUrl` take effect.
- `darkLogoUrl`, `menuLogoUrl`, `faviconUrl`, `supportUrl` (string|null)
- `adminUrlVisible` (boolean)
- `webmailStyle` (object): `loginPageColorGradientLeft`, `loginPageColorGradientRight`, `loginPageCSS`
- `adminStyle` (object): the same three plus `colorPrimary`, `colorSecondary`

---

## Stats

### `get_domain_stats` / `get_mailbox_stats`
`GET /api/v1/domains/{name}/inout` · `GET /api/v1/mailboxes/{address}/inout` — Incoming/outgoing email counts per day, last 30 days.

---

## Mailboxes

### `list_mailboxes`
`GET /api/v1/mailboxes` — All mailboxes across all domains, paginated.

### `get_mailbox`
`GET /api/v1/mailboxes/{address}` — Includes `passwordStrength`: `null` unknown, `0` very weak … `4` very strong.

### `create_mailbox`
`POST /api/v1/mailboxes` — The domain part of `address` must already exist in the account.
- `address` (required), `password` (required)
- `name`, `disabled`, `domainAdmin` (admin of the mailbox's domain), `fullAdmin` (admin of the whole account)

### `update_mailbox`
`PATCH /api/v1/mailboxes/{address}` — Change `name`, `password`, `disabled`, `domainAdmin`, `fullAdmin`. Only provided fields change.

### `delete_mailbox` ⚠️
`DELETE /api/v1/mailboxes/{address}` — Deletes the mailbox **and all stored email**. Irreversible. Requires `confirm: true`.

### `get_mailbox_sieve` / `update_mailbox_sieve`
`GET`/`PATCH /api/v1/mailboxes/{address}/sieve` — Server-side filtering ([Sieve, RFC 5228](https://datatracker.ietf.org/doc/html/rfc5228)). The update **replaces the entire script**: to add a rule, fetch the current script first and submit the merged result.

### `get_mailbox_quota` / `update_mailbox_quota`
`GET`/`PATCH /api/v1/mailboxes/{address}/quota` — `storageLimit` is in **gigabytes**; `storageUsage` is reported in **bytes**; `countUsage` is the number of stored emails.

---

## Aliases

### `list_aliases` / `get_alias`
`GET /api/v1/aliases` · `GET /api/v1/aliases/{address}` — Aliases redirect incoming mail to one or more targets (`redirectTo`).

### `create_alias`
`POST /api/v1/aliases`
- `address` (required) — the alias; its domain must exist in the account
- `redirectTo` (string[], required, min 1) — target addresses
- `name` (optional)

### `update_alias`
`PATCH /api/v1/aliases/{address}` — `redirectTo` **replaces the whole target list**; include every address that should remain.

### `delete_alias` ⚠️
`DELETE /api/v1/aliases/{address}` — Mail to the alias bounces afterwards. Requires `confirm: true`.

---

## Logs

### `list_email_logs`
`GET /api/v1/logs/email/{date}` — Email log records for one day (`date` = `YYYY-MM-DD`). Each record: `datetime`, `id`, `remoteIp`, `remoteReverse` (PTR), `localIp`, `localPort` (25/465/587), `auth` (authenticated user), `from`, `to[]`, `redirectedFrom[]`, `subject`, …

### `get_email_log_protocol`
`GET /api/v1/logs/email/{date}/{id}` — Raw SMTP/LMTP transcript for one email log record. The go-to tool for diagnosing bounces, rejections and delivery failures.

### `list_auth_logs`
`GET /api/v1/logs/auth/{date}` — Login records for one day: `datetime`, `ip`, `address`, `service`. Useful for detecting unauthorized access.
