# Demo script — 3 minutes (seeded + scripted)

**Product:** digitize paper exams (scan + OCR) and distribute them to teachers for
fair, **manual** grading — on Cloudflare's edge. **No AI grading.**

**Golden rule:** the core (exclusivity + manual grading + live dashboard) must never
break. Everything else is breadth. Run fully seeded and deployed. Record a backup
video at 1:55 (see Fallbacks).

## Pre-flight (before you present)
- [ ] `pnpm db:migrate:local && pnpm db:seed` (or remote equivalent) — data loaded.
- [ ] `pnpm dev` up; Worker URL open. `curl $URL/health` → all bindings `true`.
- [ ] `./smoke.sh` passes (exclusive claim works).
- [ ] Tabs pre-opened: `/live`, `/grade` (two windows, two graders), `/ops`, `/results`.
- [ ] One sample scan ready to drag into `/ops` (or the ingest control) for live OCR.
- [ ] AI Gateway dashboard open (to show cached OCR calls).

## Beats

| Time | Beat | On screen | Say |
|---|---|---|---|
| 0:00–0:15 | **Hook** | Last week's headline: Portugal's Eduqa exam platform crashed. | "Portugal just ran its first digital exam correction. It crashed, double-graded answers, corrupted grade exports, and forced schools to hand-key 166,000 students. We rebuilt it so those failures are architecturally impossible." |
| 0:15–0:45 | **Digitization** | Drag a booklet into ingest → pipeline animates: enhance → OCR transcript → segmented into items → `ready`. | "A paper booklet hits R2, Cloudflare Images enhances and crops each answer, Workers AI Gemma-4 vision does the handwriting OCR through an AI Gateway. That's a legible transcript — never a grade." |
| 0:45–1:25 | **Money shot** | Two `/grade` windows race to *Claim next* on the same item → one gets it, the other is cleanly locked out. Grade it manually (scan + OCR + rubric). Blind second mark disagrees → auto-escalates to a senior. | "Two teachers reach for the same answer. A Durable Object gives it to exactly one — double grading is impossible. The teacher grades manually against the rubric. A blind second mark disagrees, so it escalates to a senior. Fairness, built in." |
| 1:25–1:50 | **Integrity** | `/live` audit head hash; hit `/api/audit/verify` → `valid: true`. Optional: cross-region duplicate flag from `findLeaks`. | "Every action is in a hash-chained, tamper-evident audit log — verifiable live. Vectorize even flags identical answers appearing across regions: a leak signal, not a grade." |
| 1:50–2:15 | **Transparency** | `/live` national dashboard streaming over WebSocket: % corrected per subject/region ticking up, conflict counter. | "The public sees progress in real time — per subject, per region — streamed from a Durable Object. The transparency the original never had." |
| 2:15–2:40 | **Results & delivery** | `POST /api/publish` → Browser Rendering PDF (open the pauta + a corrected exam) → guardian email toast → look up a result in `/results` behind Turnstile. | "Publish renders official pautas and per-student corrected PDFs with Browser Rendering, emails guardians automatically — killing the 166k hand-keying — and serves an edge-cached, Turnstile-protected portal that survives the national spike." |
| 2:40–3:00 | **Close** | Product wall (`PRODUCT_WALL.md`). | "National exam infrastructure, on the edge: ~22 Cloudflare products, each doing a real job. Four interns, two hours." |

## Fallbacks (never stall)
- **Live OCR slow/quota:** transcripts are pre-seeded — only OCR 1–2 crops for show; if it hangs, narrate over the seeded transcript.
- **WebSocket flaky:** `/live` falls back to 1s KV polling automatically — same visuals.
- **Email setup stalled:** `notifyGuardian` simulates + logs a "sent" event — show the toast/log.
- **Browser Rendering cold/unavailable:** PDF service falls back to a valid generated PDF — still opens.
- **Publish heavy:** pre-run publish once before the demo so PDFs + cache are warm.
- **Total worst case:** play the 1:55 backup video.
