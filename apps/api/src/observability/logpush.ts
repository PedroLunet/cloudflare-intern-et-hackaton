import type { Env } from "../env";

/**
 * Logpush job that ships this Worker's structured logs (the `logEvent` stream) to R2,
 * giving us a durable, off-Worker archive of the audit trail for compliance/replay.
 *
 * The job itself is account-level infrastructure: it needs `CF_API_TOKEN` (Logpush edit)
 * and an R2 `LOGPUSH_R2_DESTINATION` (an `r2://bucket/path?...` string that Ops provisions).
 * Without those the helper is a safe no-op so local dev and unconfigured deploys still run.
 */

const LOGPUSH_FIELDS = [
  "Event",
  "EventTimestampMs",
  "Outcome",
  "ScriptName",
  "Logs",
  "Exceptions",
] as const;

export interface LogpushJobResult {
  configured: boolean;
  created?: boolean;
  jobId?: number;
  error?: string;
}

export function buildAuditLogpushJob(env: Env) {
  return {
    name: "exam-audit-archive",
    dataset: env.LOGPUSH_DATASET ?? "workers_trace_events",
    destination_conf: env.LOGPUSH_R2_DESTINATION,
    output_options: {
      field_names: [...LOGPUSH_FIELDS],
      output_type: "ndjson" as const,
      timestamp_format: "rfc3339" as const,
    },
    enabled: true,
  };
}

/**
 * Idempotently ensure the audit-archive Logpush job exists. Called at most once on demand
 * (e.g. from an ops task), not on the hot path. Returns `configured:false` when creds/dest
 * are missing so callers can surface a clear "provisioning pending" state.
 */
export async function ensureAuditLogpushJob(env: Env): Promise<LogpushJobResult> {
  if (!env.CF_API_TOKEN || !env.ACCOUNT_ID || !env.LOGPUSH_R2_DESTINATION) {
    return { configured: false };
  }

  const base = `https://api.cloudflare.com/client/v4/accounts/${env.ACCOUNT_ID}/logpush/jobs`;
  const headers = {
    authorization: `Bearer ${env.CF_API_TOKEN}`,
    "content-type": "application/json",
  };
  const job = buildAuditLogpushJob(env);

  // Skip creation if a job with this name already exists (idempotent).
  const existing = await fetch(base, { headers }).then((response) => response.json() as Promise<{
    result?: { id: number; name: string }[];
  }>);
  const match = existing.result?.find((entry) => entry.name === job.name);
  if (match) return { configured: true, created: false, jobId: match.id };

  const response = await fetch(base, {
    method: "POST",
    headers,
    body: JSON.stringify(job),
  });
  const payload = (await response.json()) as {
    success?: boolean;
    result?: { id: number };
    errors?: { message: string }[];
  };
  if (!response.ok || !payload.success) {
    return { configured: true, created: false, error: payload.errors?.[0]?.message ?? `HTTP ${response.status}` };
  }
  return { configured: true, created: true, jobId: payload.result?.id };
}
