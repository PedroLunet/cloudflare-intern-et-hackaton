import type { Env } from "../env";
import {
  claimNextResponse,
  emptyPoolState,
  enqueueResponses,
  PoolStateError,
  releaseClaim,
  resolveConflict,
  submitResponseGrade,
  type PoolState,
} from "./grading-state";

const STATE_KEY = "pool";

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function asObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new PoolStateError("JSON object required", "invalid");
  }
  return value as Record<string, unknown>;
}

export class GradingPoolDO {
  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {}

  private async update<T>(
    change: (state: PoolState) => { state: PoolState; value: T },
  ): Promise<T> {
    return this.state.storage.transaction(async (transaction) => {
      const current = (await transaction.get<PoolState>(STATE_KEY)) ?? emptyPoolState();
      const { state, value } = change(current);
      await transaction.put(STATE_KEY, state);
      return value;
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    try {
      if (request.method === "POST" && url.pathname === "/enqueue") {
        const body = asObject(await request.json());
        if (!Array.isArray(body.responseIds) || !body.responseIds.every((id) => typeof id === "string")) {
          return json({ error: "responseIds must be an array of strings" }, 400);
        }
        const value = await this.update((state) => {
          const result = enqueueResponses(state, body.responseIds as string[]);
          return {
            state: result.state,
            value: {
              added: result.added,
              size: Object.keys(result.state.responses).length,
            },
          };
        });
        return json(value);
      }

      if (request.method === "POST" && url.pathname === "/claim") {
        const body = asObject(await request.json());
        if (typeof body.graderId !== "string") {
          return json({ error: "graderId is required" }, 400);
        }
        const claim = await this.update((state) => {
          const result = claimNextResponse(state, body.graderId as string, Date.now());
          return { state: result.state, value: result.claim };
        });
        return json({ claim });
      }

      if (request.method === "POST" && url.pathname === "/submit") {
        const body = asObject(await request.json());
        if (
          typeof body.graderId !== "string" ||
          typeof body.responseId !== "string" ||
          typeof body.score !== "number"
        ) {
          return json({ error: "graderId, responseId, and numeric score are required" }, 400);
        }
        const configuredThreshold = Number(this.env.CONFLICT_THRESHOLD ?? 2);
        const threshold =
          typeof body.threshold === "number" ? body.threshold : configuredThreshold;
        const maxScore = typeof body.maxScore === "number" ? body.maxScore : undefined;
        const result = await this.update((state) => {
          const submitted = submitResponseGrade(state, {
            graderId: body.graderId as string,
            responseId: body.responseId as string,
            score: body.score as number,
            maxScore,
            threshold,
            now: Date.now(),
          });
          return { state: submitted.state, value: submitted.result };
        });
        return json(result);
      }

      if (request.method === "POST" && url.pathname === "/resolve") {
        const body = asObject(await request.json());
        if (
          typeof body.graderId !== "string" ||
          typeof body.responseId !== "string" ||
          typeof body.score !== "number"
        ) {
          return json({ error: "graderId, responseId, and numeric score are required" }, 400);
        }
        const maxScore = typeof body.maxScore === "number" ? body.maxScore : undefined;
        const result = await this.update((state) => {
          const resolved = resolveConflict(state, {
            graderId: body.graderId as string,
            responseId: body.responseId as string,
            score: body.score as number,
            maxScore,
            now: Date.now(),
          });
          return { state: resolved.state, value: resolved.result };
        });
        return json(result);
      }

      if (request.method === "POST" && url.pathname === "/release") {
        const body = asObject(await request.json());
        if (typeof body.graderId !== "string" || typeof body.responseId !== "string") {
          return json({ error: "graderId and responseId are required" }, 400);
        }
        await this.update((state) => ({
          state: releaseClaim(state, body.graderId as string, body.responseId as string),
          value: undefined,
        }));
        return json({ ok: true });
      }

      if (request.method === "POST" && url.pathname === "/reconcile") {
        const pool = (await this.state.storage.get<PoolState>(STATE_KEY)) ?? emptyPoolState();
        const responses = Object.values(pool.responses);
        return json({
          conflicts: responses.filter((response) => response.phase === "conflict").map((response) => response.responseId),
          final: responses.filter((response) => response.phase === "final").map((response) => response.responseId),
        });
      }

      if (request.method === "GET" && url.pathname === "/state") {
        const pool = (await this.state.storage.get<PoolState>(STATE_KEY)) ?? emptyPoolState();
        return json(pool);
      }

      return json({ error: "not found" }, 404);
    } catch (error) {
      if (error instanceof PoolStateError) {
        const status = error.code === "invalid" ? 400 : error.code === "not-found" ? 404 : 409;
        return json({ error: error.message, code: error.code }, status);
      }
      return json({ error: error instanceof Error ? error.message : "grading pool failure" }, 500);
    }
  }
}
