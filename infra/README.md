# infra/ — Ops & AI provisioning + config products

Owner: **Ops & AI Innovation** lane. This directory is the source of truth for what
Cloudflare resources exist, their IDs (handed to Backend for `wrangler.jsonc`), and
the dashboard-configured breadth products for the product wall.

## 1. Provisioning (minute 0 — unblocks everyone)

```bash
./infra/provision.sh            # create D1, R2 x2, KV, Queues, Vectorize (idempotent)
DRY_RUN=1 ./infra/provision.sh  # preview only
```

The script writes discovered IDs to `infra/resource-ids.env` (gitignored). Hand these
to **Backend**, who owns `wrangler.jsonc`:

| Binding | Resource | wrangler.jsonc field | From |
|---|---|---|---|
| `DB` | D1 `examdb` | `d1_databases[0].database_id` | `D1_DATABASE_ID` |
| `SCANS` | R2 `exam-scans` | `r2_buckets` (name only) | — |
| `PDFS` | R2 `exam-pdfs` | `r2_buckets` (name only) | — |
| `CACHE` | KV `CACHE` | `kv_namespaces[0].id` | `KV_CACHE_ID` |
| `INGEST_QUEUE` / `NOTIFY_QUEUE` | Queues `ingest` / `notify` | `queues.producers/consumers` (name only) | — |
| `ANSWERS` | Vectorize `answers` | `vectorize` (name only) | — |
| `AI` | Workers AI | `ai` (no id) | — |
| `BROWSER` | Browser Rendering | `browser` (no id) | dashboard enable |
| `SEND_EMAIL` | Email Workers | `send_email` (name only) | Email Routing verify |

### Vars & secrets to set (Backend / Ops)
```bash
# vars (wrangler.jsonc "vars" or dashboard)
AI_GATEWAY_ID=exam
RESULTS_PORTAL_URL=https://<web-host>/results   # optional (email links)
EMAIL_FROM=results@<verified-domain>            # optional

# secrets
pnpm exec wrangler secret put TURNSTILE_SECRET
```

## 2. Dashboard-only products
See `config-products.md` for the breadth products (Access, WAF, Rate Limiting, Zaraz,
Logpush, Secrets Store, Hyperdrive) — each with setup + a one-line product-wall blurb.

## 3. AI layer (this lane owns the code)
- `apps/api/src/services/ocr.ts` — Workers AI Gemma-4 vision OCR via **AI Gateway** (caching). OCR only.
- `apps/api/src/services/integrity.ts` — Vectorize cross-region leak detection (`findLeaks`).
- `apps/api/src/services/delivery/` — Browser Rendering PDFs, guardian email, Turnstile, KV results cache.

## 4. Smoke (done criteria)
- `ocr(bytes)` returns text via AI Gateway (cached on repeat) — visible in the AI Gateway dashboard.
- `POST /api/publish` → real PDF in `PDFS` R2 + a "guardian notified" event + `/results` behind Turnstile.
- `findLeaks(examId)` returns cross-region matches on the seeded "leaked" answers.
- ≥4 config products live and documented here.
