# Product wall — every Cloudflare product, doing a real job

Closing slide. Each product maps to a **documented failure** of Portugal's 2026 Eduqa
platform. Highlight **AI Gateway + Workers AI OCR** (the AI-innovation story).
`LIVE` = working in the demo · `SEEDED` = demonstrated via seed data · `ROADMAP` = documented.

## Core (must be LIVE)
| Product | Job | Fixes |
|---|---|---|
| **Workers** | One Worker serves API + React app (Assets) | monolith crash → edge scale |
| **Workers Assets** | Serves the SPA; edge-cached portal | portal fell over under load |
| **Durable Objects** | `GradingPoolDO` atomic exclusive claim + fair balancing + blind double-mark; `ProgressDO` WS; `AuditDO` hash chain | double grading, lost work, no integrity |
| **D1** | System of record (exams, papers, responses, grades) | fragile central DB |
| **Analytics Engine** | Metric per claim/grade/publish | no load testing / telemetry |

## AI innovation (highlight)
| Product | Job | Fixes |
|---|---|---|
| **Workers AI** | Gemma-4 vision **OCR** of handwriting → transcript (never a grade) | fragile scan/transcription pipeline |
| **AI Gateway** | Caching + analytics + rate-limit in front of OCR (show cached calls + cost saved) | no observability, repeated cost |
| **Vectorize** | Cross-region duplicate/leak detection (`findLeaks`) — integrity signal | no integrity checks |
| **Images** | Deskew / enhance / per-item crop before OCR | re-digitization churn |

## Pipeline & delivery
| Product | Job | Fixes |
|---|---|---|
| **R2** | Scans (`exam-scans`) + generated PDFs (`exam-pdfs`) | lost/mishandled artifacts |
| **Queues** | `ingest` + `notify` decouple the pipeline | cascade failures |
| **Workflows** | Durable, retrying `IngestionWorkflow` + `PublishWorkflow` = real contingency | no contingency plan |
| **Browser Rendering** | Official pautas + per-student corrected PDFs | corrupted pauta export |
| **Email** | Auto-notify guardians results are ready | 166k students+guardians hand-keyed |
| **KV** | Edge-cached results snapshot for `/results` | portal spike |

## Trust, security & ops
| Product | Job | Fixes |
|---|---|---|
| **Turnstile** | Bot protection on `/results` lookup | abuse / scraping |
| **Zero Trust Access** | Gate `/ops` + `/grade` to identity | public admin surface |
| **WAF** | Managed rules block injection/scan | "offline for maintenance" vuln |
| **Rate Limiting** | Protect claim + results endpoints | concurrent-load crash |
| **Logpush → R2** | Immutable audit archive | no tamper-evident trail |
| **Secrets Store** | Custody of Turnstile/email secrets | secrets sprawl |
| **Hyperdrive** | Pooled/cached access to mock legacy ministry Postgres | legacy interop |
| **Zaraz** | Off-main-thread portal tags | slow portal under spike |

**Tagline:** *National exam infrastructure, on the edge. ~22 Cloudflare products, each with a real job. 4 interns, 2 hours.*
