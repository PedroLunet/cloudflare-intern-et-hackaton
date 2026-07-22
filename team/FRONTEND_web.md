# FRONTEND — Web (the "wow")

**You:** the frontend engineer. Four production-grade views that make the story obvious in 3 minutes.
Own `apps/web/`. Mock-first against the contract, then wire to Backend's real API at 1:10.

Full product context: `../TEAM_BRIEF.md`. One-liner: digitize paper exams (scan + OCR) and distribute
them to teachers for **manual** grading, on Cloudflare's edge. **No AI grading.** Your screens carry the
demo: a **digitization/OCR moment**, an **exclusivity money-shot**, a **live transparency dashboard**, a
**results portal**. Make it look like real national infrastructure — clean, confident, fast. English UI.

## You own (directories)
`apps/web/` only. **Don't** edit `apps/api`, `packages/shared`, or `wrangler.jsonc`.

## The frozen contract (import from `packages/shared`, don't redefine)
```ts
type ResponseStatus = "pending"|"locked"|"graded"|"double"|"conflict"|"final";
interface StudentResponse { id:string; paperId:string; examId:string; itemId:string; studentAlias:string;
  region:string; cropKey?:string; ocrText:string; status:ResponseStatus; }   // ocrText = transcript assist
interface Item { id:string; examId:string; number:number; maxScore:number; rubric:string;
  anchors:{answer:string;score:number}[]; }
interface ProgressSnapshot { examId:string; total:number; graded:number; conflicts:number;
  perItem:Record<string,{total:number;graded:number}>; updatedAt:number; }
```
```
POST /api/grade/claim   { examId,itemId,graderId }   -> { response: StudentResponse | null }
POST /api/grade/submit  { responseId,graderId,score } -> { ok, next?: StudentResponse }
GET  /api/progress?examId=                            -> ProgressSnapshot
WS   /api/ws?examId=                                  -> stream of ProgressSnapshot
GET  /api/results?examNumber=&token=                  -> { student, grades[], pdfUrl }
GET  /api/audit/verify                                -> { head, valid, count }
```

## Deliverables (React + Vite + Tailwind + shadcn/ui, dark, framer-motion)
- **Design system first:** tokens, typography, cards, gauges, badges, toasts. Calm "govtech but modern".
- **`/grade` — grading console (money shot):** big "Claim next answer"; **scan crop is the primary surface**,
  with an **OCR transcript toggle** (readable text — assist only) and a **rubric + max-score + anchor
  answers** reference panel; **manual score entry** with **keyboard shortcuts** (digits, Enter=submit,
  N=next). Clear **"locked to you"** state. In blind double-mark mode, never show the first score. A
  "Grader" name switch (teacher/senior) for the demo.
- **`/live` — public transparency dashboard:** live % gauge, per-subject/region bars, conflict counter,
  optional "duplicates flagged" tile, and the **audit head hash** with a green "chain verified" check.
  `WS /api/ws` (fallback: poll `/api/progress` every 1s).
- **`/ops` — ministry console:** pipeline funnel (uploaded→processing→ready→graded), per-school table,
  "Extend deadline" button, incident feed. (Behind Access later — don't depend on it.)
- **`/results` — student portal:** exam-number lookup **behind a Turnstile widget** (sitekey from PM);
  on success show grades + "Download corrected exam (PDF)" (`pdfUrl`).

## Mock-first
`src/api/` layer with a `VITE_MOCK` flag + realistic fake data matching the contract, so all four views
are demoable before the backend is up. At 1:10 flip `VITE_MOCK=false`. Build output → `apps/web/dist`
(Backend's Worker serves it via Assets).

## Need from others
Backend → deployed API base URL. PM → Turnstile **sitekey**.

## Agent split
1. Design system + shared components + layout/nav + role switch.
2. `/grade` (keyboard-driven, scan crop + OCR toggle + rubric panel, manual score, locked state).
3. `/live` (WS hook + charts + audit verify tile).
4. `/ops` + `/results` (funnel, tables, Turnstile widget, PDF download).

## Done / demo-ready
- All four views production-grade and navigable; `/live` updates in real time (mock or real).
- `/grade` full keyboard flow: claim → read scan/transcript → enter score → submit → next, with a "locked to you" cue.
- `/results` gated by Turnstile, renders grades + PDF link.

## Copy-paste agent kickoff
"Build a React (Vite + TypeScript + Tailwind + shadcn/ui, dark, framer-motion) SPA in `apps/web` with
routes `/grade`, `/live`, `/ops`, `/results`, typed against `packages/shared`, with a `src/api/` layer
toggled by `VITE_MOCK` (realistic mock data matching the contract). `/grade` is a keyboard-driven
**manual** grading console: the scanned answer crop is the primary surface, with an OCR transcript toggle
(assist only) and a rubric + anchor-answers panel, and manual score entry — NO AI grading. Clear 'locked
to you' state. `/live` is a public dashboard with live gauges + per-subject/region bars via `WS /api/ws`
(poll `/api/progress` fallback) + an audit 'chain verified' tile. `/ops` shows a pipeline funnel,
per-school table, incident feed. `/results` is a Turnstile-gated exam-number lookup showing grades + a
corrected-exam PDF download. Make it look like polished national infrastructure. Build to `apps/web/dist`."
