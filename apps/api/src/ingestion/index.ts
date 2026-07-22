import { ingestRequestSchema } from "@exam/shared";
import type { Env, IngestionParams } from "../env";
import { parseCropRegions, parseScanRotation } from "./images";

const MAX_SCAN_BYTES = 20 * 1024 * 1024;
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/avif": "avif",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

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
  const contentType = scan.type.toLowerCase();
  const extension = IMAGE_EXTENSIONS[contentType];
  if (!extension) throw new Error("a JPEG, PNG, WebP, AVIF, GIF, or HEIC image scan is required");
  if (scan.size === 0 || scan.size > MAX_SCAN_BYTES) {
    throw new Error("an image scan between 1 byte and 20 MB is required");
  }

  const examId = requiredText(form, "examId");
  const studentId = requiredText(form, "studentId");
  let cropRegions: IngestionParams["cropRegions"];
  let rotation: IngestionParams["rotation"];
  try {
    cropRegions = parseCropRegions(form.get("regions"));
    rotation = parseScanRotation(form.get("rotation"));
  } catch (error) {
    throw new Error(`valid crop metadata is required: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!env.SCANS || !env.DB || !env.INGEST_QUEUE || !env.INGESTION) {
    throw new Error("ingestion is unavailable because its bindings are not provisioned");
  }

  const paperId = crypto.randomUUID();
  const scanKey = `scans/${encodeURIComponent(examId)}/${paperId}/booklet.${extension}`;
  const scanBytes = await scan.arrayBuffer();
  let stored = false;
  let paperCreated = false;

  try {
    await env.SCANS.put(scanKey, scanBytes, {
      httpMetadata: { contentType },
      customMetadata: { examId, studentId, paperId, rotation: String(rotation ?? 0) },
    });
    stored = true;
    await env.DB.prepare(
      "INSERT INTO papers (id, examId, studentId, scanKey, status) VALUES (?, ?, ?, ?, 'uploaded')",
    )
      .bind(paperId, examId, studentId, scanKey)
      .run();
    paperCreated = true;

    const params: IngestionParams = {
      paperId,
      examId,
      studentId,
      scanKey,
      ...(cropRegions ? { cropRegions } : {}),
      ...(rotation !== undefined ? { rotation } : {}),
    };
    await env.INGEST_QUEUE.send({ type: "ingest", ...params });
  } catch (error) {
    if (paperCreated) {
      await env.DB.prepare("DELETE FROM papers WHERE id = ? AND status = 'uploaded'")
        .bind(paperId)
        .run()
        .catch(() => undefined);
    }
    if (stored) await env.SCANS.delete(scanKey).catch(() => undefined);
    throw error;
  }

  return { paperId };
}
