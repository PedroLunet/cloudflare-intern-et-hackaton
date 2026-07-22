# Team split — 4 people, parallel lanes

Send each person their doc. Every doc is self-contained (embeds context + the frozen contract), so you
can hand it straight to your agents.

**Product in one line:** digitize paper exams (scan + OCR) and distribute them to teachers for fair,
**manual** grading — on Cloudflare's edge. **No AI grading.** OCR + integrity + transparency only.

| Person | Role | Doc | Owns (directories) |
|---|---|---|---|
| **Backend "radar" guy** | Core + realtime + observability (lead/deploy) | `BACKEND_core_realtime.md` | `packages/shared`, `wrangler.jsonc`, root config, `apps/api/src/index.ts`, `apps/api/src/do/`, `apps/api/src/observability/` |
| **Workflows girl** | Data + both Workflows | `WORKFLOWS_pipeline.md` | `db/`, `apps/api/src/ingestion/`, `apps/api/src/workflows/`, `apps/api/src/queues/` |
| **Frontend guy** | Web | `FRONTEND_web.md` | `apps/web/` |
| **Ops & AI Innovation girl** | AI (OCR) + delivery + security + demo (co-integrator) | `OPS_AI_INNOVATION.md` | `apps/api/src/services/` (ocr, integrity, delivery), AI Gateway, `infra/`, `demo/`, provisioning + dashboard-config products |

## Cross-lane seams (the only places lanes touch)

```
                 packages/shared (types)  ← Backend owns, everyone imports
                          │
  Workflows: IngestionWorkflow ──enqueue(responseIds)──▶ Backend: GradingPoolDO ──▶ ProgressDO ──ws──▶ Frontend: /live
  Workflows: writes StudentResponse rows ─────────────▶ D1 ◀──── Backend: /claim reads response by id
  Ops/AI: ocr(bytes) + integrity ─────────────────────▶ called by Workflows' IngestionWorkflow
  Workflows: PublishWorkflow ──renderPautaPdf/notifyGuardian──▶ Ops/AI: delivery services
  Ops/AI: verifyTurnstile(token) ─────────────────────▶ called by Backend: /results
  Ops/AI: Turnstile sitekey ──────────────────────────▶ given to Frontend for /results
  Ops/AI: provisioned resource IDs/keys ──────────────▶ given to Backend for wrangler.jsonc
  Backend: API contract ──────────────────────────────▶ Frontend builds against it (mock → real at 1:10)
```

The old "Lane D" split cleanly: the **workflow orchestration** → Workflows girl; the **AI layer
(OCR / AI Gateway / Vectorize) + delivery + security/config + demo** → Ops & AI Innovation girl.

## `apps/api/src/services/` ownership (all Ops & AI Innovation)
- `services/ocr.ts`, `services/integrity.ts` (AI layer) → **Ops & AI Innovation**
- `services/delivery/**` (pdf, email, turnstile, kv cache) → **Ops & AI Innovation**
- Workflows + Backend import these as **typed stubs** first.

## Rules that keep N agents from colliding
1. **`packages/shared` is law** (Backend owns). Need a type change? Announce first.
2. **One person = their own directories** (table above). Don't edit another lane's files.
3. **`wrangler.jsonc` is Backend-owned.** Need a binding/secret? Tell Backend; Backend adds it.
4. Everyone mocks behind the contract until **1:10**, then integrate.
5. **Deploy continuously.** Backend ships hello-world by 0:15. Broken deploy = stop-the-line.

## Timeline (shared)
- 0:00–0:20 Ops/AI provisions resources + Backend scaffolds/deploys + freeze contract
- 0:20–1:10 swarm build vs mocks
- 1:10–1:40 integration wave → green the core (exclusivity + manual grading + live dashboard)
- 1:40–1:55 breadth + polish
- 1:55–2:10 FREEZE, deploy, smoke test, rehearse demo, backup video

Master brief with full detail: `../TEAM_BRIEF.md`.
