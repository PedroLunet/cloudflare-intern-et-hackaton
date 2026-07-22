import type { Env } from "../env";

const EMBEDDING_MODEL = "@cf/baai/bge-base-en-v1.5";
/** Cosine score above which two answers from different regions are flagged as a possible leak. */
const DEFAULT_LEAK_THRESHOLD = 0.92;
const DEFAULT_SAMPLE_SIZE = 25;
const MAX_RESPONSES = 500;

function embeddingFrom(result: unknown): number[] | null {
  if (!result || typeof result !== "object") return null;
  const data = (result as { data?: unknown }).data;
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
  return data[0].every((value) => typeof value === "number") ? (data[0] as number[]) : null;
}

async function embed(env: Env, text: string): Promise<number[] | null> {
  if (!env.AI) return null;
  const runner = env.AI as unknown as { run(model: string, input: unknown): Promise<unknown> };
  return embeddingFrom(await runner.run(EMBEDDING_MODEL, { text: [text] }));
}

export async function embedAndUpsert(
  env: Env,
  input: { responseId: string; text: string; examId: string; region?: string },
): Promise<{ indexed: boolean }> {
  if (!env.AI || !env.ANSWERS || !input.text.trim()) return { indexed: false };

  const embedding = await embed(env, input.text);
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

export interface LeakMatch {
  responseId: string;
  matchId: string;
  score: number;
  region: string;
  matchRegion: string;
}

export interface LeakReport {
  examId: string;
  available: boolean;
  checked: number;
  sampled: number;
  threshold: number;
  leaks: LeakMatch[];
}

interface ResponseRegionRow {
  id: string;
  ocrText: string;
  region: string;
}

/**
 * Cross-region duplicate / leak detection (INTEGRITY SIGNAL, never a grade).
 *
 * Pulls the exam's responses from D1, then for a bounded sample uses the vectors
 * already stored in Vectorize (falling back to re-embedding the transcript) to find
 * near-identical answers submitted from a DIFFERENT region — the classic "leaked
 * answer key" pattern. Region truth always comes from D1, not vector metadata.
 */
export async function findLeaks(
  env: Env,
  examId: string,
  options: { threshold?: number; sampleSize?: number } = {},
): Promise<LeakReport> {
  const threshold = options.threshold ?? DEFAULT_LEAK_THRESHOLD;
  const sampleSize = options.sampleSize ?? DEFAULT_SAMPLE_SIZE;

  if (!env.AI || !env.ANSWERS || !env.DB) {
    return { examId, available: false, checked: 0, sampled: 0, threshold, leaks: [] };
  }

  const rows = await env.DB.prepare(
    `SELECT r.id, r.ocrText, sch.region
       FROM responses r
       JOIN papers p ON p.id = r.paperId
       JOIN students s ON s.id = p.studentId
       JOIN schools sch ON sch.id = s.schoolId
      WHERE r.examId = ?
      LIMIT ?`,
  )
    .bind(examId, MAX_RESPONSES)
    .all<ResponseRegionRow>();

  const responses = rows.results ?? [];
  const regionById = new Map(responses.map((row) => [row.id, row.region]));
  const sample = responses.filter((row) => row.ocrText.trim().length > 0).slice(0, sampleSize);

  const seenPairs = new Set<string>();
  const leaks: LeakMatch[] = [];
  let checked = 0;

  for (const row of sample) {
    let vector: number[] | null = null;
    try {
      const [stored] = await env.ANSWERS.getByIds([row.id]);
      if (stored && Array.isArray(stored.values)) vector = stored.values as number[];
    } catch {
      vector = null;
    }
    if (!vector) vector = await embed(env, row.ocrText);
    if (!vector) continue;
    checked++;

    const result = await env.ANSWERS.query(vector, {
      topK: 6,
      filter: { examId },
    });

    for (const match of result.matches ?? []) {
      if (match.id === row.id || match.score < threshold) continue;
      const matchRegion = regionById.get(match.id) ?? "unknown";
      if (matchRegion === row.region) continue;

      const pairKey = [row.id, match.id].sort().join("::");
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      leaks.push({
        responseId: row.id,
        matchId: match.id,
        score: Number(match.score.toFixed(4)),
        region: row.region,
        matchRegion,
      });
    }
  }

  leaks.sort((a, b) => b.score - a.score);
  return { examId, available: true, checked, sampled: sample.length, threshold, leaks };
}
