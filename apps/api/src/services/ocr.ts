import type { Env } from "../env";

const OCR_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const OCR_SYSTEM_PROMPT = [
  "Transcribe the visible exam response exactly as written.",
  "Preserve line breaks, mathematical notation, and uncertain text markers.",
  "Do not assess correctness, assign a score, suggest a grade, or rewrite the answer.",
].join(" ");

export interface OcrInput {
  image: ArrayBuffer;
  mimeType?: string;
}

export interface OcrResult {
  text: string;
  model: string;
  available: boolean;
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

export async function ocr(env: Env, input: OcrInput): Promise<OcrResult> {
  if (!env.AI) return { text: "", model: OCR_MODEL, available: false };

  const imageUrl = `data:${input.mimeType ?? "image/jpeg"};base64,${toBase64(input.image)}`;
  const runner = env.AI as unknown as {
    run(model: string, input: unknown, options?: unknown): Promise<unknown>;
  };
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
    env.AI_GATEWAY_ID
      ? { gateway: { id: env.AI_GATEWAY_ID, skipCache: false, cacheTtl: 3600 } }
      : undefined,
  );

  return { text: responseText(result).trim(), model: OCR_MODEL, available: true };
}
