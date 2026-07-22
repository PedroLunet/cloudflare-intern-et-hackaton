import type { Env } from "../env";

const OCR_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const OCR_SYSTEM_PROMPT = [
  "Transcribe the visible exam response exactly as written.",
  "Preserve line breaks, mathematical notation, and uncertain text markers.",
  "Do not assess correctness, assign a score, suggest a grade, or rewrite the answer.",
].join(" ");
const CACHE_TTL_SECONDS = 3600;
const MAX_ATTEMPTS = 3;
/** Workers AI vision payloads are capped well under this; guard against oversized scans. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export interface OcrInput {
  image: ArrayBuffer;
  mimeType?: string;
}

export interface OcrResult {
  text: string;
  model: string;
  available: boolean;
  attempts: number;
  error?: string;
}

function toBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function responseText(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const value = result as Record<string, unknown>;
  if (typeof value.response === "string") return value.response;
  if (typeof value.result === "string") return value.result;
  return "";
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * OCR a scanned answer crop with Workers AI Gemma-4 vision, routed through AI Gateway
 * (caching + analytics). Handwriting / multilingual friendly. Retries transient
 * failures with backoff. OCR ONLY — it never assesses correctness or assigns a grade.
 */
export async function ocr(env: Env, input: OcrInput): Promise<OcrResult> {
  if (!env.AI) return { text: "", model: OCR_MODEL, available: false, attempts: 0 };
  if (input.image.byteLength === 0) {
    return { text: "", model: OCR_MODEL, available: true, attempts: 0, error: "empty image" };
  }
  if (input.image.byteLength > MAX_IMAGE_BYTES) {
    return { text: "", model: OCR_MODEL, available: true, attempts: 0, error: "image exceeds size limit" };
  }

  const imageUrl = `data:${input.mimeType ?? "image/jpeg"};base64,${toBase64(input.image)}`;
  const runner = env.AI as unknown as {
    run(model: string, input: unknown, options?: unknown): Promise<unknown>;
  };
  const gatewayOptions = env.AI_GATEWAY_ID
    ? { gateway: { id: env.AI_GATEWAY_ID, skipCache: false, cacheTtl: CACHE_TTL_SECONDS } }
    : undefined;

  let lastError = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const result = await runner.run(
        OCR_MODEL,
        {
          messages: [
            { role: "system", content: OCR_SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: "Return transcription only." },
                { type: "image_url", image_url: { url: imageUrl } },
              ],
            },
          ],
        },
        gatewayOptions,
      );
      const text = responseText(result).trim();
      if (text) return { text, model: OCR_MODEL, available: true, attempts: attempt };
      lastError = "empty transcription";
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    if (attempt < MAX_ATTEMPTS) await sleep(250 * attempt);
  }

  return { text: "", model: OCR_MODEL, available: true, attempts: MAX_ATTEMPTS, error: lastError };
}
