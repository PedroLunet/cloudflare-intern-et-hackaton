import type { Env } from "../env";

const EMBEDDING_MODEL = "@cf/baai/bge-base-en-v1.5";

function embeddingFrom(result: unknown): number[] | null {
  if (!result || typeof result !== "object") return null;
  const data = (result as { data?: unknown }).data;
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
  return data[0].every((value) => typeof value === "number") ? (data[0] as number[]) : null;
}

export async function embedAndUpsert(
  env: Env,
  input: { responseId: string; text: string; examId: string; region?: string },
): Promise<{ indexed: boolean }> {
  if (!env.AI || !env.ANSWERS || !input.text.trim()) return { indexed: false };

  const runner = env.AI as unknown as {
    run(model: string, input: unknown): Promise<unknown>;
  };
  const embedding = embeddingFrom(
    await runner.run(EMBEDDING_MODEL, { text: [input.text] }),
  );
  if (!embedding) return { indexed: false };

  await env.ANSWERS.upsert([
    {
      id: input.responseId,
      values: embedding,
      metadata: { examId: input.examId, region: input.region ?? "unknown" },
    },
  ]);
  return { indexed: true };
}
