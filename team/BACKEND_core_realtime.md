# BACKEND ("radar") — Core + realtime + observability  (LEAD / INTEGRATOR / DEPLOY)

**You:** the backend engineer. Own the spine. Make double-grading *architecturally impossible* (Durable
Objects), distribute answers fairly, stream progress live, keep a tamper-evident audit chain, own the
observability ("radar") that powers the dashboards, and own the monorepo + deploy so everyone integrates.

Full product context: `../TEAM_BRIEF.md`. One-liner: digitize paper exams (scan + OCR) and distribute
them to teachers for **manual** grading, on Cloudflare's edge. **No AI grading.**

## You own (directories)
`packages/shared` · `wrangler.jsonc` · root config (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`)
· `apps/api/src/index.ts` (Hono) · `apps/api/src/do/` (Durable Objects) · `apps/api/src/observability/`
(Analytics Engine + Logpush helpers). You are the **sole editor of `wrangler.jsonc` and `packages/shared`.**

## The frozen contract (you own `packages/shared`)
```ts
export type Role = "teacher" | "senior" | "ministry";
export type PaperStatus = "uploaded" | "processing" | "ready" | "error";
export type ResponseStatus = "pending" | "locked" | "graded" | "double" | "conflict" | "final";
export interface Exam { id:string; subject:string; code:string; phase:string; examDate:string; }
export interface Item { id:string; examId:string; number:number; maxScore:number; rubric:string;
  anchors:{answer:string;score:number}[]; }
export interface StudentResponse { id:string; paperId:string; examId:string; itemId:string;
  studentAlias:string; region:string; cropKey?:string; ocrText:string; status:ResponseStatus; }
export interface Assignment { id:string; responseId:string; graderId:string; state:ResponseStatus;
  score?:number; lockedAt?:number; gradedAt?:number; }
export interface ProgressSnapshot { examId:string; total:number; graded:number; conflicts:number;
  perItem:Record<string,{total:number;graded:number}>; updatedAt:number; }
export interface AuditEntry { seq:number; ts:number; actor:string; action:string; entityType:string;
  entityId:string; thisHash:string; prevHash:string; }
```
```
POST /api/ingest            (multipart)                 -> { paperId }              (delegates to Workflows)
POST /api/grade/claim       { examId,itemId,graderId }  -> { response: StudentResponse | null }
POST /api/grade/submit      { responseId,graderId,score}-> { ok, next?: StudentResponse }   (score = manual)
GET  /api/progress?examId=                              -> ProgressSnapshot          (KV-cached)
WS   /api/ws?examId=                                    -> stream of ProgressSnapshot
POST /api/publish           { examId }                  -> { ok, pdfCount }          (starts Workflows' PublishWorkflow)
GET  /api/results?examNumber=&token=                    -> { student, grades[], pdfUrl } (calls PM.verifyTurnstile)
GET  /api/audit/verify                                  -> { head, valid, count }
```

## Deliverables
1. **Monorepo scaffold** (pnpm workspaces): `packages/shared`, `apps/api`, `apps/web` (shell), `db` (shell). *(Already scaffolded in this repo — extend it.)*
2. **`packages/shared`**: types above + zod schemas + a tiny typed API client for Frontend.
3. **`wrangler.jsonc`** with **every binding stubbed** (below). Add bindings when a teammate asks.
4. **Hono API** (`apps/api/src/index.ts`): all routes above. `/ingest`,`/publish` call Workflows; `/results` calls PM's `verifyTurnstile`. Import stubs first.
5. **Durable Objects** (`apps/api/src/do/`):
   - `GradingPoolDO` (`${examId}:${itemId}`): `enqueue(responseIds)`, `claimNext(graderId)` (atomic — one
     `pending`→`locked`, **fair balancing**), `submit(graderId,responseId,score)` (manual score + spawn
     **blind 2nd mark**), `reconcile()` (marks differ > threshold → `conflict` → senior). Notifies `ProgressDO`.
   - `ProgressDO`: hibernatable WebSockets; broadcasts `ProgressSnapshot`; mirrors to KV for the poll fallback.
   - `AuditDO`: append-only SHA-256 **hash chain**; `append`, `head`, `verify`.
6. **Observability ("radar")**: an `apps/api/src/observability/` helper wrapping **Analytics Engine**
   `writeDataPoint` (grade/claim/publish events) + a **Logpush** job to R2 for the audit archive. This
   telemetry powers Frontend's `/live` and `/ops`. Expose a small `GET /api/metrics?examId=` if handy.
7. **Deploy pipeline**: hello-world by **0:15**; redeploy continuously; a `smoke.sh`.

Key design: DO stores only **queue + assignment state**; response *content* lives in D1 (Workflows lane).
`/claim` = `GradingPoolDO.claimNext()` → responseId → read `StudentResponse` from D1 → return it.

## Bindings you declare in wrangler.jsonc
`durable_objects` (GRADING_POOL, PROGRESS, AUDIT) + migrations · `d1_databases` (DB) · `kv_namespaces`
(CACHE) · `r2_buckets` (SCANS, PDFS) · `queues` (ingest, notify) · `ai` (AI — OCR) · `vectorize` (ANSWERS,
optional) · `browser` (BROWSER) · `workflows` (INGESTION, PUBLISH) · `analytics_engine_datasets` (METRICS)
· `assets` (serves `apps/web/dist`) · `hyperdrive` (optional) · secret `TURNSTILE_SECRET`.

## Interfaces — provide / consume
- **Provide:** `packages/shared` types; `GradingPoolDO.enqueue()`/`AuditDO` (Workflows calls); deployed API (Frontend binds); bindings (all lanes request).
- **Consume:** Workflows' D1 `responses` (read in `/claim`) + Workflows' `IngestionWorkflow`/`PublishWorkflow`; PM's `verifyTurnstile` (`/results`). Import as typed stubs first.

## Agent split
1. Scaffold niceties + `wrangler.jsonc` + deploy + `smoke.sh`.
2. `GradingPoolDO` (exclusivity + fair balancing + double-mark + conflict) + race unit test.
3. `ProgressDO` + WebSocket + KV snapshot + poll fallback.
4. `AuditDO` hash chain + `observability/` (Analytics + Logpush).

## Done / smoke test
- Two parallel `/api/grade/claim` (same `{examId,itemId}`) → **different** responseIds, always.
- `/api/grade/submit` records a manual score; response leaves the pool.
- `/api/progress` + `/api/ws` reflect grades within ~1s; `/api/audit/verify` → `{valid:true}`.
- `wrangler deploy` green; URL serves Frontend's build.

## Copy-paste agent kickoff
"Extend the pnpm monorepo in this repo. In `packages/shared` keep the TS contract authoritative. In
`apps/api/src/do/` implement `GradingPoolDO` with atomic `claimNext(graderId)` that locks exactly one
`pending` response with fair workload balancing (no two callers get the same one), `submit()` recording a
**manual** score and enqueuing a blind second mark for a different grader, and `reconcile()` flagging
conflicts and escalating to a senior. Implement `ProgressDO` (hibernatable WebSocket broadcasting
`ProgressSnapshot`, mirrored to KV) and `AuditDO` (append-only SHA-256 hash chain + verify). Wire all
routes from the contract in `apps/api/src/index.ts`; `/ingest`,`/publish`,`/results` call typed stubs for
the Workflows and PM lanes. Add `apps/api/src/observability/` wrapping Analytics Engine + a Logpush job.
Keep `wrangler.jsonc` with all bindings. Add `smoke.sh` racing two claims. Deploy with wrangler."
