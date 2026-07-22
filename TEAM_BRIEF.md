# TEAM BRIEF — Edge-Native Exam Digitization & Grading Platform (codename TBD)

Cloudflare Interns Hackathon · Theme: Innovation · 4 people · ~2h · unlimited AI agents · English UI

## 0. TL;DR (read this first)

We rebuild Portugal's failed 2026 national-exam platform on Cloudflare's edge:
**digitize paper exams (scan + OCR) and distribute them to teachers for fair, manual grading** — so the
original's failures become architecturally impossible, plus the fairness, integrity, and transparency it
never had. **No AI grading — humans grade; the platform guarantees exclusivity, fairness, scale, and trust.**

- Stack: **Hono + React (Vite) on Workers Assets**, **Drizzle + D1**. One Worker serves API + web.
- Judged on: **polished core + breadth of Cloudflare products** (~22 products, each with a real job).
- The core demo that MUST work: **two teachers race for the same answer → one is atomically locked
  out** (Durable Objects), teacher **grades it manually**, and a **live transparency dashboard** ticks up.
- Everything else is high-value breadth that must NEVER break the core.
- Work in 4 lanes against a **shared TypeScript contract** (`packages/shared`). Deploy continuously.

## 1. The real scandal (our narrative anchor)

July 2026: Portugal ran the first large-scale **digital correction** of national secondary exams
(they decide university admission), on the new **Eduqa** platform (run by IEQA, successor to IAVE).
Model: paper exams → scanned → teachers grade scans online → grades exported to schools (pautas) →
students/guardians see results. It became a national crisis. Documented failures:

- Central platform **crashed under concurrent load** (cascade failures).
- **No exclusivity** in assignment → teachers **re-graded answers already corrected** / lost work.
- **Scan pipeline fragility** → many exams had to be **re-digitized**.
- **Security vulnerability** → platform pulled offline "for maintenance".
- Technical error in Física e Química A → **grade revision for 12,613 students**; **pauta export corrupted**.
- **Delays** → deadline extended, results late, **secondary enrollment postponed**.
- The "consult your corrected exam" fix forced schools to **hand-key 166,000+ students + guardians**.
- Experts' verdict: **no load testing, no simulation, no contingency plan**, too much change at once.

Every one of these maps to a Cloudflare primitive. That mapping is our pitch.

## 2. What we're building — 6 pillars

1. **Digitization** — R2 (scans) → Cloudflare Images (deskew/enhance/crop per item) → Workers AI
   Gemma-4 vision **OCR** (handwriting→text, QR/ID) via AI Gateway → Queues + Workflows (durable,
   retrying pipeline = real contingency). OCR gives legible transcripts + search + integrity — **not grading**.
2. **Distribution & manual grading** — Durable Objects `GradingPoolDO`: atomic **exclusive** assignment
   (double-grading impossible) + **fair workload balancing** across teachers + **blind double-marking** +
   **discrepancy escalation** to a senior. Teachers grade **manually** against the item rubric, with the
   scan crop + OCR transcript side by side. No AI grading.
3. **Integrity & audit** — **hash-chained tamper-evident audit** (DO + Logpush to R2); *optional*
   cross-region duplicate detection via **Vectorize** (integrity signal, not grading).
4. **Trust & transparency** — live public dashboard, % corrected per subject/region over WebSocket
   (`ProgressDO`), Analytics Engine metrics, public chain-verify endpoint.
5. **Results & delivery** — Browser Rendering `/pdf` → official pautas + per-student corrected PDFs →
   R2 signed URLs; edge-cached results portal (Workers Assets + Cache + KV) survives national spike;
   Turnstile on lookup; **Email auto-notifies guardians** (kills the 166k hand-keying).
6. **Security & ops** — Zero Trust Access on grader/ministry apps; WAF + Rate Limiting + DDoS; Secrets
   Store; Hyperdrive (mock legacy Postgres); Zaraz on portal; ministry incident-command console.

### Cloudflare products (all justified)

Workers · Workers Assets · Durable Objects · D1 · R2 · KV · Queues · Workflows · Workers AI (OCR) ·
AI Gateway · Vectorize (optional) · Images · Browser Rendering · Turnstile · Zero Trust Access · WAF ·
Rate Limiting · Email · Analytics Engine · Logpush · Hyperdrive · Zaraz · Secrets Store.

## 3. Architecture

Monorepo (pnpm workspaces):

```
/packages/shared/   # TS types + zod schemas = THE CONTRACT (source of truth)
/apps/api/          # Worker (Hono) + Durable Objects + Workflows + Queue consumers
/apps/web/          # React (Vite + Tailwind + shadcn/ui): 4 routed views + role switch
/db/                # Drizzle schema + migrations + seed.ts
/wrangler.jsonc     # every binding declared up front (stub even if unused early)
```

- One Worker serves the API and the built React app via the **Assets** binding → single deploy.
- Web = one SPA, 4 views by route + a dev role switch:
  `/grade` (console) · `/live` (public dashboard) · `/ops` (ministry) · `/results` (portal).

### Durable Objects

- `GradingPoolDO` — id = `${examId}:${itemId}` — holds response queue + assignment state in DO SQLite.
  Methods: `enqueue(responseIds)`, `claimNext(graderId)` (atomic lock + fair balancing, returns one),
  `submit(graderId, responseId, score)` (records manual mark + spawns blind 2nd mark),
  `reconcile()` (marks differ > threshold → `conflict` → escalate to senior). Notifies ProgressDO.
- `ProgressDO` — id = examId (+ "global") — hibernatable WebSockets, broadcasts progress deltas.
- `AuditDO` — id = "global" — append-only hash chain; `head()` returns latest hash for verify.

### Two Workflows

- `IngestionWorkflow`: R2 fetch → Images enhance+crop → Workers AI **OCR** (via AI Gateway) →
  (optional) Vectorize upsert → write responses to D1 → enqueue into GradingPoolDO → mark paper ready.
- `PublishWorkflow`: reconcile all pools → compute finals → Browser Rendering PDFs → R2 → KV cache
  results snapshot → Queue notify → Email fan-out → audit + analytics.

## 4. THE SHARED CONTRACT (freeze at 0:10 — everyone codes against this)

`packages/shared/src/types.ts`

```ts
export type Role = "teacher" | "senior" | "ministry";
export type PaperStatus = "uploaded" | "processing" | "ready" | "error";
export type ResponseStatus = "pending" | "locked" | "graded" | "double" | "conflict" | "final";

export interface Exam { id: string; subject: string; code: string; phase: string; examDate: string; }
export interface Item {
  id: string; examId: string; number: number; maxScore: number; rubric: string;
  anchors: { answer: string; score: number }[];   // reference answers shown to the teacher
}
export interface StudentResponse {
  id: string; paperId: string; examId: string; itemId: string;
  studentAlias: string; region: string;
  cropKey?: string;      // R2 key of the scanned crop the teacher grades
  ocrText: string;       // OCR transcript (assist only — teacher grades from the scan)
  status: ResponseStatus;
}
export interface Assignment {
  id: string; responseId: string; graderId: string;
  state: ResponseStatus; score?: number; lockedAt?: number; gradedAt?: number;
}
export interface ProgressSnapshot {
  examId: string; total: number; graded: number; conflicts: number;
  perItem: Record<string, { total: number; graded: number }>; updatedAt: number;
}
export interface AuditEntry {
  seq: number; ts: number; actor: string; action: string;
  entityType: string; entityId: string; thisHash: string; prevHash: string;
}
```

### HTTP/WS API (all JSON unless noted)

```
POST /api/ingest            (multipart scan)             -> { paperId }
POST /api/grade/claim       { examId,itemId,graderId }   -> { response: StudentResponse | null }
POST /api/grade/submit      { responseId,graderId,score }-> { ok, next?: StudentResponse }
GET  /api/progress?examId=                               -> ProgressSnapshot        (KV-cached)
WS   /api/ws?examId=                                     -> stream of ProgressSnapshot
POST /api/publish           { examId }                   -> { ok, pdfCount }
GET  /api/results?examNumber=&token=  (Turnstile token)  -> { student, grades[], pdfUrl }
GET  /api/audit/verify                                   -> { head, valid, count }
```

### D1 tables (Drizzle)

`schools(id,name,region,clusterId)` · `students(id,schoolId,name,alias,guardianEmail,examNumber)` ·
`exams` · `items` · `papers(id,examId,studentId,scanKey,status)` ·
`responses(id,paperId,examId,itemId,cropKey,ocrText,embedId,status)` ·
`assignments` · `grades(id,responseId,graderId,score,pass)` · `graders(id,name,role,subjects)` ·
`audit(seq,ts,actor,action,entityType,entityId,payloadHash,prevHash,thisHash)` · `incidents`.

## 5. Conventions & swarm discipline (N agents, no collisions)

- **`packages/shared` is law.** Change a type? Announce in team chat before editing.
- **One lane = one top-level directory.** Agents don't edit other lanes' files.
- **Mock behind the contract** until 1:10, then integrate. Frontend uses a `VITE_MOCK` flag.
- **Deploy continuously** (`wrangler deploy`) — first hello-world by 0:15. Broken deploy = stop-the-line.
- Commit small, push often; A is the integrator / merge-conflict owner.
- Feature flags in KV so half-built products can be hidden in the demo build.
- All secrets via `wrangler secret put` / Secrets Store — never in code.

## 6. THE FOUR LANES

### Lane A — Platform core + realtime (OWNER: ______) [lead / integrator / deploy]

Deliverables: monorepo scaffold, `packages/shared`, `wrangler.jsonc` with ALL bindings stubbed, Hono
app, `GradingPoolDO` (exclusive claim + fair balancing + double-mark + conflict), `ProgressDO` (WS),
`AuditDO` (hash chain), continuous deploy + smoke test.
Done when: two clients calling `/api/grade/claim` never get the same response; `/api/ws` streams progress.
Agents: (1) DO grading logic (2) WebSocket/ProgressDO (3) AuditDO hash-chain (4) wrangler/infra/deploy.

### Lane B — Frontend (OWNER: ______)

Deliverables: design system (Tailwind + shadcn, dark, motion), 4 views:

- `/grade` grading console: "Claim next", scan crop + OCR transcript + rubric reference, **manual** score entry, keyboard shortcuts.
- `/live` public transparency dashboard: live gauges, per-subject/region bars, conflict counter, audit head hash.
- `/ops` ministry: pipeline health, per-school progress, "extend deadline", incident feed.
- `/results` portal: exam-number lookup behind Turnstile, grades + "download corrected PDF".

Done when: all four look demo-grade and bind to the contract (mock then real).
Agents: one per view + one on design system / shared components.

### Lane C — Data + pipeline (OWNER: ______)

Deliverables: Drizzle schema + migrations; **seed.ts** (schools, ~500 students across regions, 2–3
subjects e.g. Matemática A / Física e Química A / Português, realistic answers with **OCR transcript
text**, rubrics + anchor answers, multiple graders for distribution, and a few duplicate "leaked"
answers across regions for optional integrity); R2 ingestion endpoint; Cloudflare Images transforms
(enhance + per-item crop); Queues (`ingest`, `notify`); `IngestionWorkflow` (OCRs each crop); Analytics
Engine `writeDataPoint` on each grade + publish.
Done when: running seed populates a full gradeable exam; ingestion turns a scan into ready responses.
Agents: (1) schema+seed (2) R2+Images ingestion (3) Workflows+Queues (4) Analytics.

### Lane D — OCR + trust + delivery + breadth (OWNER: ______)

Deliverables: Workers AI **OCR** (`@cf/google/gemma-4-26b-a4b-it` vision, handwriting/multilingual) via
**AI Gateway** (cache) → legible transcripts for Lane C's pipeline — **no AI grading**; *optional*
Vectorize index (`@cf/baai/bge-base-en-v1.5`, 768-dim) for cross-region duplicate/leak detection
(integrity); Browser Rendering `/pdf` for pautas + corrected-exam PDFs → R2; Email guardian notify
(Email Workers `send_email` or MailChannels; simulate if setup stalls); Turnstile on `/results`;
**side-quests (never block core):** Zero Trust Access on `/ops`+`/grade`, WAF managed rule, Rate
Limiting rule, Zaraz on portal, Hyperdrive → mock Neon Postgres, Logpush → R2, Secrets Store.
Done when: OCR turns a scan crop into text; Publish produces a real PDF; Turnstile verifies.
Agents: (1) OCR + AI Gateway (2) Vectorize integrity (optional) (3) PDFs + Email (4) security/config side-quests.

## 7. Timeline (2h + 10m buffer)

- **0:00–0:20** Provision resources (Lane C/D, see §8) + A scaffolds & deploys hello-world + freeze contract.
- **0:20–1:10** Swarm build against contract with mocks.
- **1:10–1:40** Integration wave: web → real endpoints; green the core (exclusivity + manual grading + live dashboard); load seed.
- **1:40–1:55** Breadth + polish: OCR, PDFs, email, transparency visuals, audit view, optional Vectorize integrity; toggle WAF/Zaraz/Access.
- **1:55–2:10** FREEZE. Final deploy. Smoke-test checklist. Rehearse demo x2. Record backup video.

## 8. Resource provisioning checklist (DO AT MINUTE 0 — real long pole)

```bash
wrangler d1 create examdb
wrangler r2 bucket create exam-scans
wrangler kv namespace create CACHE
wrangler queues create ingest && wrangler queues create notify
wrangler vectorize create answers --dimensions=768 --metric=cosine   # optional (integrity)
# AI Gateway: create gateway "exam" in dashboard; note account id (used for OCR routing)
# Turnstile: create sitekey/secret in dashboard
# Browser Rendering: enable; add `browser` binding
# (side-quests) Access app, Hyperdrive config (Neon), Zaraz, Logpush job
```

Bindings to declare in `wrangler.jsonc`: d1_databases, r2_buckets, kv_namespaces,
queues (producers + consumers), durable_objects (+ migrations), ai, vectorize, browser, workflows,
analytics_engine_datasets, assets, (hyperdrive).

## 9. Demo script (3 min, seeded + scripted)

1. **15s hook** — last week's headline on screen.
2. **30s digitization** — drop a booklet → pipeline animates (enhance → OCR transcript → segmented → ready).
3. **40s money shot** — a booklet auto-distributes across teachers; two graders race for one answer → one cleanly locked out; teacher grades **manually** (scan + OCR transcript + rubric); blind double-mark → discrepancy auto-escalates to a senior.
4. **25s integrity** — audit hash chain verifies live (+ optional cross-region duplicate flag).
5. **25s transparency** — live national dashboard streaming.
6. **25s results** — Publish → PDF + guardian email + instant Turnstile-gated portal.
7. **20s close** — product wall: "national exam infra, on the edge, 4 interns, 2 hours."

## 10. Risks → mitigations

- Provisioning lag → do at minute 0, in parallel.
- Agent integration drift → shared types + mocks + continuous deploy + single integrator (A).
- WebSocket time-sink → 1s polling fallback on KV snapshot ready to swap.
- OCR latency/quota → pre-OCR'd transcripts in seed; AI Gateway cache; live-OCR only 1–2 crops in the demo.
- Access/Email/Hyperdrive setup → strict side-quests; mock if slipping; never block core.
- Demo fragility → fully seeded, scripted, deployed; backup video recorded at 1:55.

## 11. Copy-paste agent kickoff prompts

**LANE A:** "Scaffold a pnpm monorepo: packages/shared (TS types from the brief §4), apps/api (Hono on
Cloudflare Workers with Assets serving apps/web build), apps/web (Vite React + Tailwind + shadcn), db
(Drizzle + D1). Implement GradingPoolDO with atomic claimNext(graderId) that locks exactly one pending
response with fair workload balancing, submit() that records a manual score and triggers a blind second
mark, reconcile() that flags conflicts; ProgressDO with hibernatable WebSocket broadcasting
ProgressSnapshot; AuditDO append-only SHA-256 hash chain. Wire the API in §4. Provide wrangler.jsonc
with all bindings. Deploy."

**LANE B:** "Build a React (Vite + Tailwind + shadcn, dark, framer-motion) SPA with routes /grade /live
/ops /results per brief §6, typed against packages/shared, using a mock API layer toggled by VITE_MOCK.
/grade shows scan crop + OCR transcript + rubric with manual score entry (no AI grading). Make it look
production-grade: gauges, live-updating bars, keyboard-driven grading."

**LANE C:** "Create Drizzle schema for the D1 tables in brief §4 and a seed.ts generating ~500 students
across regions, 3 subjects, realistic answers with OCR transcript text, rubrics + anchor answers,
multiple graders, and a few duplicated 'leaked' answers across regions (optional integrity). Build the
R2 ingestion endpoint, Cloudflare Images enhance+crop, Queues ingest/notify, and IngestionWorkflow that
OCRs each crop and ends by enqueueing responses into GradingPoolDO. Emit Analytics Engine data points."

**LANE D:** "Implement OCR via Workers AI (@cf/google/gemma-4-26b-a4b-it vision, handwriting) routed
through AI Gateway with caching — no AI grading. Optionally build a Vectorize index (bge-base-en-v1.5,
768-dim) for cross-region duplicate/leak detection (integrity). Generate pautas + corrected-exam PDFs
with Browser Rendering /pdf to R2. Add guardian Email notify, Turnstile on /results. Side-quests (don't
block core): Access on /ops+/grade, WAF + Rate Limiting rules, Zaraz, Hyperdrive → Neon mock, Logpush → R2."
