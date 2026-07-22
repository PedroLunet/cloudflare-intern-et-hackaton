import type { AuditAppendInput } from "../do/audit";
import type { Env } from "../env";

export type MetricEvent = "claim" | "grade" | "conflict" | "ingest" | "publish";

export function writeMetric(
  env: Env,
  event: MetricEvent,
  details: { examId: string; itemId?: string; value?: number },
): void {
  env.METRICS?.writeDataPoint({
    blobs: [event, details.examId, details.itemId ?? ""],
    doubles: [details.value ?? 1],
    indexes: [details.examId],
  });
}

export async function appendAudit(env: Env, entry: AuditAppendInput): Promise<void> {
  const id = env.AUDIT.idFromName("global");
  const response = await env.AUDIT.get(id).fetch("https://audit.internal/append", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(entry),
  });
  if (!response.ok) {
    throw new Error(`audit append failed: ${response.status}`);
  }
}

// Logpush consumes Worker logs externally; structured records keep that export verifiable.
export function logEvent(event: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ ts: Date.now(), event, ...fields }));
}

export { buildAuditLogpushJob, ensureAuditLogpushJob } from "./logpush";
export type { LogpushJobResult } from "./logpush";
