# OPERATIONS & AI INNOVATION — AI (OCR) + delivery + security + demo  (CO-INTEGRATOR)

**You:** Operations & AI Innovation. Two hats:
- **AI Innovation** — own the product's AI layer: **OCR** (Workers AI + AI Gateway) + optional **Vectorize**
  integrity. (No AI grading — OCR/integrity only.)
- **Operations** — provisioning, delivery (PDF/email/portal), security/config products, and the demo.

You + Backend are the two integrators. Most of your work is AI-service code + config + glue + owning the
story — lean on agents. Full context: `../TEAM_BRIEF.md`. One-liner: digitize paper exams (scan + OCR) and
distribute them to teachers for **manual** grading, on Cloudflare's edge. **No AI grading.**

## You own (directories)
- **AI:** `apps/api/src/services/ocr.ts` · `apps/api/src/services/integrity.ts` (optional Vectorize) · the **AI Gateway** config.
- **Delivery:** `apps/api/src/services/delivery/` (`pdf.ts`, `email.ts`, `turnstile.ts`, `index.ts`).
- **Ops:** `infra/` (provisioning + dashboard-config notes) · `demo/` (script, assets, product-wall slide).

Backend owns `wrangler.jsonc` — you **request** bindings/secrets from Backend.

## Responsibility 1 — Minute-0 provisioning (unblocks everyone)
Run the checklist, hand IDs/keys to Backend (for `wrangler.jsonc`) + the **Turnstile sitekey** to Frontend:
```bash
wrangler d1 create examdb
wrangler r2 bucket create exam-scans        # + a `pdfs` bucket for outputs
wrangler kv namespace create CACHE
wrangler queues create ingest && wrangler queues create notify
wrangler vectorize create answers --dimensions=768 --metric=cosine   # optional (integrity)
# Dashboard: AI Gateway "exam" gateway · Turnstile sitekey/secret · enable Browser Rendering
```

## Responsibility 2 — AI layer (your "AI Innovation" showcase)
- **`ocr(bytes): string`** in `services/ocr.ts` — **Workers AI** Gemma-4 vision (handwriting/multilingual)
  routed through **AI Gateway** (caching). **OCR only — it never assigns a grade.** Called by the Workflows
  lane's `IngestionWorkflow` — **stub + export it EARLY** so they can import.
- Own the **AI Gateway**: caching, rate-limit, analytics, guardrails. Screenshot its dashboard (cached OCR
  calls, latency, cost saved) for the **product wall** — this is the AI-innovation narrative.
- *(optional)* `services/integrity.ts`: `embedAndUpsert(response)` + `findLeaks(examId)` via **Vectorize**
  (`@cf/baai/bge-base-en-v1.5`, 768-dim, cosine) → flag near-identical answers across **regions**. Integrity, not grading.

Pre-OCR'd transcripts already live in the seed (Workflows lane), so the demo never depends on a live call —
live-OCR only 1–2 crops for show.

## Responsibility 3 — Delivery services (stub `services/delivery/index.ts` EARLY so Workflows can import)
- **`renderPautaPdf(examId)` + `renderCorrectedPdf(paperId): pdfUrl`** — **Browser Rendering** `/pdf` → `PDFS` R2 → signed URL.
- **`notifyGuardian(studentId, pdfUrl)`** — **Email** (Email Workers `send_email` or MailChannels); driven by the `notify` queue consumer. Simulate a "sent" toast if setup stalls — never block.
- **`verifyTurnstile(token): boolean`** — used by Backend's `/results`.
- **Public results cache** — write the results snapshot to **KV** so `/results` is edge-fast under load.

## Responsibility 4 — Security + breadth config products (mostly dashboard; NEVER block core)
Track each in `infra/` with a screenshot/note for the **product wall**:
Zero Trust **Access** on `/ops`+`/grade` · **WAF** managed rule · **Rate Limiting** rule · **Zaraz** on the
portal · **Logpush** → R2 (audit archive) · **Secrets Store** for keys · **Hyperdrive** → a mock Neon
Postgres ("legacy ministry DB"). Aim for ≥4 live; the rest documented as roadmap.

## Responsibility 5 — Demo + coordination
- Own the **3-min demo script** (`../TEAM_BRIEF.md` §9), rehearse x2, record a **backup video** at 1:55.
- Build the **product-wall** slide (every Cloudflare product + its real job — highlight AI Gateway + OCR).
- Run the smoke checklist with Backend; keep seam contracts honest; unblock cross-lane stubs.

## Interfaces
- **Provide:** `ocr()` + `integrity` (Workflows' `IngestionWorkflow` calls them); delivery services
  (Workflows' `PublishWorkflow` + Backend's `/results` call them); Turnstile **sitekey** → Frontend;
  provisioned resources → Backend.
- **Consume:** Backend's `AuditDO` + deployed API; Workflows' `responses`/`grades` snapshot.
- **Ask Backend** to add bindings: `AI`, `vectorize` (ANSWERS, optional), `browser` (BROWSER), `PDFS` (R2),
  `notify` queue, `CACHE` (KV), secrets (`TURNSTILE_SECRET`, email keys), `hyperdrive` (optional).

## Agent split
1. Provisioning + AI Gateway setup + binding/secret requests.
2. `ocr()` (Workers AI via AI Gateway) + optional `integrity` (Vectorize).
3. Browser Rendering PDFs (`pdf.ts`).
4. Email + Turnstile + KV results cache (`email.ts`, `turnstile.ts`).
5. Dashboard-config products + `infra/` notes.
6. Demo script + product-wall slide + backup video.

## Done / smoke test
- `ocr(bytes)` returns readable text for a sample crop via AI Gateway (cached on repeat); AI Gateway dashboard shows the calls.
- `POST /api/publish` → a real PDF in `PDFS` + a "guardian notified" event + `/results` works behind Turnstile.
- ≥4 config products live and documented in `infra/`; demo rehearsed twice; backup video recorded.

## Copy-paste agent kickoff
"You own the AI layer + operations. In `apps/api/src/services/ocr.ts` implement `ocr(bytes)` via Workers AI
Gemma-4 vision (handwriting OCR) routed through an AI Gateway with caching — OCR only, never grades; export
it so the Workflows lane imports a stub immediately. Optionally add `services/integrity.ts`
(`embedAndUpsert`/`findLeaks`) using a Vectorize index (bge-base-en-v1.5, 768-dim, cosine) to flag
near-identical answers across regions. In `apps/api/src/services/delivery/` implement
`renderPautaPdf`/`renderCorrectedPdf` (Browser Rendering /pdf → PDFS R2 signed URL), `notifyGuardian`
(Email; simulate if setup stalls), `verifyTurnstile`, and a KV results cache; export from `index.ts`.
Provision the Cloudflare resources (D1, R2, KV, Queues, Vectorize, AI Gateway, Turnstile, Browser
Rendering) and hand IDs/keys to Backend + the Turnstile sitekey to Frontend. Configure dashboard-only
products (Access, WAF, Rate Limiting, Zaraz, Logpush, Secrets Store, optional Hyperdrive) and document each
in `infra/` for the product wall. Own the demo. Never block the core."
