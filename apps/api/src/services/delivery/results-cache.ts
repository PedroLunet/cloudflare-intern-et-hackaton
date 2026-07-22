import type { Env } from "../../env";

/** Default TTL for a student's cached results payload (seconds). */
const DEFAULT_TTL_SECONDS = 300;

/** KV key for a single student's results — matches the read path in the /results route. */
export function resultsCacheKey(examNumber: string): string {
  return `result:${examNumber}`;
}

/** KV key for an exam-wide published snapshot written by the PublishWorkflow. */
export function publishedSnapshotKey(examId: string): string {
  return `published:${examId}`;
}

/**
 * Cache a student's results snapshot in KV so the public portal survives a national
 * traffic spike (edge reads, no D1 round-trip). No-op when KV is not provisioned.
 */
export async function cacheStudentResults(
  env: Env,
  examNumber: string,
  payload: unknown,
  ttlSeconds: number = DEFAULT_TTL_SECONDS,
): Promise<{ cached: boolean }> {
  if (!env.CACHE) return { cached: false };
  await env.CACHE.put(resultsCacheKey(examNumber), JSON.stringify(payload), {
    expirationTtl: ttlSeconds,
  });
  return { cached: true };
}

/** Read a cached student results snapshot from KV, or null on miss. */
export async function getCachedStudentResults<T = unknown>(
  env: Env,
  examNumber: string,
): Promise<T | null> {
  if (!env.CACHE) return null;
  return (await env.CACHE.get(resultsCacheKey(examNumber), "json")) as T | null;
}

/**
 * Pre-warm the results cache for a batch of students at publish time so the very
 * first portal lookup after results drop is already an edge hit.
 */
export async function warmResultsCache(
  env: Env,
  entries: Array<{ examNumber: string; payload: unknown }>,
  ttlSeconds: number = DEFAULT_TTL_SECONDS,
): Promise<{ warmed: number }> {
  if (!env.CACHE) return { warmed: 0 };
  let warmed = 0;
  for (const entry of entries) {
    await env.CACHE.put(resultsCacheKey(entry.examNumber), JSON.stringify(entry.payload), {
      expirationTtl: ttlSeconds,
    });
    warmed++;
  }
  return { warmed };
}
