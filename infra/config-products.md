# Config / breadth products — setup + product-wall blurbs

Each maps a documented failure of Portugal's 2026 Eduqa platform to a Cloudflare
primitive. Target ≥4 live; the rest documented as roadmap. Status: `LIVE` / `PLANNED`.
Screenshot each live one for the product wall (`demo/PRODUCT_WALL.md`).

| # | Product | Status | Real job (product-wall blurb) |
|---|---|---|---|
| 1 | **Zero Trust Access** | PLANNED | Locks `/ops` + `/grade` to authenticated graders/ministry — no public grading console. |
| 2 | **WAF (managed rules)** | PLANNED | Blocks the injection/scan traffic that took the original platform "offline for maintenance". |
| 3 | **Rate Limiting** | PLANNED | Protects `/api/grade/claim` + `/results` from the concurrent-load cascade that crashed Eduqa. |
| 4 | **Zaraz** | PLANNED | Third-party tags on the public portal loaded off the main thread — fast portal under a national spike. |
| 5 | **Logpush → R2** | PLANNED | Ships the tamper-evident audit log to R2 for an immutable, exportable archive. |
| 6 | **Secrets Store** | PLANNED | Central custody for `TURNSTILE_SECRET` + email keys — never in source. |
| 7 | **Hyperdrive → Neon** | PLANNED | Fronts a mock "legacy ministry Postgres" with pooled, cached edge access. |

## Setup notes

### 1. Zero Trust Access (`/ops`, `/grade`)
Zero Trust dashboard → Access → Applications → Add self-hosted app.
- Domain: `<worker-host>/ops` (repeat for `/grade`).
- Policy: `Allow` where email ∈ team / IdP group. Add a bypass for `/api/*` if needed for the smoke test.
- Product wall: "grading + ministry consoles are identity-gated at the edge."

### 2. WAF managed rules
Security → WAF → Managed rules → deploy Cloudflare Managed Ruleset (+ OWASP core).
- Add a custom rule: challenge non-EU ASN traffic to `/results` if abuse appears.

### 3. Rate Limiting
Security → WAF → Rate limiting rules.
- `/api/grade/claim`: > 60 req/min per IP → block 1m.
- `/results`: > 30 req/min per IP → managed challenge.

### 4. Zaraz
Zaraz → enable on the portal zone; add analytics tag. Portal is Workers Assets, so
Zaraz runs server-side at the edge.

### 5. Logpush → R2
Logs → Logpush → create job → dataset `workers_trace_events` → destination R2 `exam-pdfs`
(or a dedicated `exam-logs` bucket) → filter to audit events. Pairs with the `AuditDO`
hash chain for defense-in-depth.

### 6. Secrets Store
Store `TURNSTILE_SECRET` + email API keys in Secrets Store; reference from the Worker.
Fallback today: `wrangler secret put TURNSTILE_SECRET`.

### 7. Hyperdrive → mock Neon Postgres
`wrangler.jsonc` already declares `LEGACY_DB` with a `localConnectionString`. For remote:
create a Neon Postgres, then `wrangler hyperdrive create legacy-ministry --connection-string=...`
and set the id. Represents the "legacy ministry DB" the platform must interoperate with.

## Provisioned via CLI (see provision.sh)
Workers · Workers Assets · Durable Objects · D1 · R2 (scans + pdfs) · KV · Queues
(ingest + notify) · Vectorize · Workers AI · AI Gateway · Browser Rendering · Email ·
Analytics Engine · Turnstile.
