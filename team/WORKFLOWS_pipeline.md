# WORKFLOWS — Data + both Workflows

**You:** the workflows engineer. Own the data backbone **and both durable Workflows end-to-end**. Your
**seed** unblocks everyone (Backend + Frontend get real data early). The AI **OCR** lives in the
Operations & AI Innovation lane — you just call her `ocr()` inside the ingestion pipeline.

Full product context: `../TEAM_BRIEF.md`. One-liner: digitize paper exams (scan + OCR) and distribute
them to teachers for **manual** grading, on Cloudflare's edge. **No AI grading.**

## You own (directories)
`db/` (Drizzle schema + migrations + `seed.ts`) · `apps/api/src/ingestion/` · `apps/api/src/workflows/`
(**both** `ingestion.ts` + `publish.ts`) · `apps/api/src/queues/`. *(OCR/Vectorize services are owned by
the Ops & AI Innovation lane — you import them.)*

## The frozen contract — D1 tables (you own the schema)
```ts
// StudentResponse row = the unit a teacher grades. Coordinate this exact shape with Backend.
export interface StudentResponse { id:string; paperId:string; examId:string; itemId:string;
  studentAlias:string; region:string;
  cropKey?:string;   // R2 key of the scanned crop (what the teacher grades)
  ocrText:string;    // OCR transcript (assist only — teacher grades from the scan)
  status:"pending"|"locked"|"graded"|"double"|"conflict"|"final"; }
```
Tables: `schools(id,name,region,clusterId)` · `students(id,schoolId,name,alias,guardianEmail,examNumber)`
· `exams(id,subject,code,phase,examDate)` · `items(id,examId,number,maxScore,rubric,anchors)` ·
`papers(id,examId,studentId,scanKey,status)` ·
`responses(id,paperId,examId,itemId,cropKey,ocrText,embedId,status)` ·
`assignments(id,responseId,graderId,state,score,lockedAt,gradedAt)` · `grades(id,responseId,graderId,score,pass)`
· `graders(id,name,role,subjects)` · `audit(...)` · `incidents(id,ts,type,message,severity,resolved)`.

## Deliverables
1. **Drizzle schema + migrations** for all tables (in `db/`).
2. **`db/seed.ts` (do this FIRST — unblocks Backend + Frontend):** ~500 students across regions; 3 subjects
   (**Matemática A / Física e Química A / Português**); realistic `responses` with **`ocrText` transcripts**
   (so the demo never needs a live OCR call); `items` with **rubric + anchor answers**; **multiple `graders`**
   (teacher/senior) so distribution/balancing is demoable; a few **identical "leaked" answers across
   different regions** (feeds Ops/AI's optional integrity). Enough `pending` responses that `/grade` is instantly demoable.
3. **R2 ingestion endpoint** (`apps/api/src/ingestion/`): scanned booklet → `SCANS` bucket → `ingest` queue msg.
4. **Cloudflare Images**: enhance/deskew + crop per item region → store crops, set `cropKey`.
5. **`IngestionWorkflow`** (`workflows/ingestion.ts`): R2 fetch → Images enhance+crop → **`ocr()` (from Ops/AI
   lane)** → *(optional)* **`integrity.embedAndUpsert()` (from Ops/AI lane)** → write `responses` to D1 →
   **`GradingPoolDO.enqueue(responseIds)` (Backend)** → mark paper `ready`. Every step retryable.
6. **`PublishWorkflow`** (`workflows/publish.ts`): reconcile pools → compute final `grades` → call **Ops/AI's**
   `renderPautaPdf(examId)` + `renderCorrectedPdf(paperId)` → KV cache snapshot → enqueue `notify` → write audit.
7. **Queues** (`apps/api/src/queues/`): `ingest` (producer+consumer) + `notify` (producer; consumer with Ops/AI's email).
8. **Analytics Engine** `writeDataPoint` on grade/publish (coordinate with Backend's observability helper).

## Interfaces
- **Provide:** D1 schema + seeded exam; `responses` rows Backend reads in `/claim`; both Workflows.
- **Consume:** Backend's `GradingPoolDO.enqueue()` + `AuditDO`; **Ops/AI's** `ocr()`, optional
  `integrity.embedAndUpsert()`, and delivery services (`renderPautaPdf`, `renderCorrectedPdf`,
  `notifyGuardian`). Import all as typed stubs first so you're never blocked.
- **Ask Backend** to add bindings: `DB`, `SCANS`, `IMAGES`, `ingest`+`notify` queues, `ANALYTICS`,
  `workflows` (INGESTION, PUBLISH). (AI/Vectorize/browser bindings are requested by the Ops/AI lane.)
  Don't edit `wrangler.jsonc` yourself.

## Agent split
1. Drizzle schema + migrations + **seed.ts** (top priority).
2. R2 ingestion endpoint + Cloudflare Images enhance/crop.
3. `IngestionWorkflow` + Queues + `GradingPoolDO.enqueue` (calls Ops/AI's `ocr()`).
4. `PublishWorkflow` (calls Ops/AI delivery) + Analytics data points.

## Done / smoke test
- Seed populates a complete, gradeable exam; Backend's `/claim` returns real responses.
- POST a scan → workflow crops + calls `ocr()`, `responses` go `ready` + enqueued.
- `POST /api/publish` reconciles + finalizes grades + triggers Ops/AI's PDF/email.

## Copy-paste agent kickoff
"In `db/` define a Drizzle schema + migrations for the tables in `../TEAM_BRIEF.md` targeting Cloudflare
D1, and write `seed.ts`: ~500 students across regions, 3 subjects (Matemática A, Física e Química A,
Português), realistic `responses.ocrText` transcripts, `items` rubric + anchors, multiple graders
(teacher/senior), and several identical 'leaked' answers across regions (optional integrity). Build the R2
ingestion endpoint + Cloudflare Images enhance/crop. Build `workflows/ingestion.ts` (R2 → Images →
`ocr()` [imported from the Ops/AI lane] → optional `integrity.embedAndUpsert()` → write responses → call
`GradingPoolDO.enqueue` → ready, retryable) and `workflows/publish.ts` (reconcile → finalize grades → call
Ops/AI's `renderPautaPdf`/`renderCorrectedPdf`/`notifyGuardian` → KV cache → notify → audit). Wire
`ingest`/`notify` queues and Analytics data points. Import Backend + Ops/AI functions as typed stubs.
There is NO AI grading."
