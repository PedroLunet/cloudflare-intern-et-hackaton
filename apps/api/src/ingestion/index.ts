import { ingestRequestSchema } from "@exam/shared";
import type { Env, IngestionParams } from "../env";

export interface AcceptedIngestion {
  paperId: string;
  workflowId?: string;
}

function requiredText(form: FormData, key: string): string {
  const value = form.get(key);
  if (typeof value !== "string" || !value.trim()) throw new Error(`${key} is required`);
  return value.trim();
}

export async function acceptIngestion(request: Request, env: Env): Promise<AcceptedIngestion> {
  const form = await request.formData();
  const parsed = ingestRequestSchema.safeParse({ scan: form.get("scan") ?? form.get("file") });
  if (!parsed.success) throw new Error("multipart scan file is required");
  const { scan } = parsed.data;

  const examId = requiredText(form, "examId");
  const studentId = requiredText(form, "studentId");
  const paperId = crypto.randomUUID();
  const scanKey = `exams/${examId}/papers/${paperId}/${scan.name || "scan"}`;

  if (env.SCANS) {
    await env.SCANS.put(scanKey, await scan.arrayBuffer(), {
      httpMetadata: { contentType: scan.type || "application/octet-stream" },
      customMetadata: { examId, studentId, paperId },
    });
  }

  if (env.DB) {
    await env.DB.prepare(
      "INSERT INTO papers (id, examId, studentId, scanKey, status) VALUES (?, ?, ?, ?, 'uploaded')",
    )
      .bind(paperId, examId, studentId, scanKey)
      .run();
  }

  const params: IngestionParams = { paperId, examId, studentId, scanKey };
  if (env.INGESTION) {
    const instance = await env.INGESTION.create({ id: `ingest-${paperId}`, params });
    return { paperId, workflowId: instance.id };
  }
  if (env.INGEST_QUEUE) {
    await env.INGEST_QUEUE.send({ type: "ingest", ...params });
  }
  return { paperId };
}
