import {
  auditVerifyResponseSchema,
  gradeClaimRequestSchema,
  gradeResolveRequestSchema,
  gradeSubmitRequestSchema,
  metricsRequestSchema,
  metricsResponseSchema,
  progressRequestSchema,
  progressSnapshotSchema,
  publishRequestSchema,
  resultsRequestSchema,
  resultsResponseSchema,
  studentResponseSchema,
  type StudentResponse,
} from "@exam/shared";
import { Hono } from "hono";
import { acceptIngestion } from "./ingestion";
import type { Env } from "./env";
import { appendAudit, ensureAuditLogpushJob, logEvent, writeMetric } from "./observability";
import { handleQueue } from "./queues";
import { verifyTurnstile } from "./services/delivery";

interface ResponseRow {
  id: string;
  paperId: string;
  examId: string;
  itemId: string;
  studentAlias: string;
  region: string;
  cropKey: string | null;
  ocrText: string;
  status: string;
  maxScore: number;
}

interface PoolClaim {
  responseId: string;
  pass: 1 | 2;
  existing: boolean;
}

interface PoolSubmit {
  responseId: string;
  pass: 1 | 2;
  status: "double" | "final" | "conflict";
  scores: number[];
  idempotent: boolean;
}

interface PoolResolve {
  responseId: string;
  pass: 3;
  status: "final";
  scores: number[];
  idempotent: boolean;
}

interface ProgressRow {
  itemId: string;
  total: number;
  graded: number;
  conflicts: number;
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const app = new Hono<{ Bindings: Env }>();

function poolStub(env: Env, examId: string, itemId: string): DurableObjectStub {
  return env.GRADING_POOL.get(env.GRADING_POOL.idFromName(`${examId}:${itemId}`));
}

async function internalJson<T>(
  stub: DurableObjectStub,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await stub.fetch(`https://internal${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    const status = response.status === 400 || response.status === 404 ? response.status : response.status >= 500 ? 502 : 409;
    throw new ApiError(status, data.error ?? `internal request failed: ${response.status}`);
  }
  return data;
}

async function loadResponse(db: D1Database, responseId: string): Promise<{ response: StudentResponse; maxScore: number } | null> {
  const row = await db
    .prepare(
      `SELECT r.id, r.paperId, r.examId, r.itemId, s.alias AS studentAlias,
        sch.region, r.cropKey, r.ocrText, r.status, i.maxScore
       FROM responses r
       JOIN papers p ON p.id = r.paperId
       JOIN students s ON s.id = p.studentId
       JOIN schools sch ON sch.id = s.schoolId
       JOIN items i ON i.id = r.itemId
       WHERE r.id = ?`,
    )
    .bind(responseId)
    .first<ResponseRow>();
  if (!row) return null;

  const parsed = studentResponseSchema.safeParse({
    id: row.id,
    paperId: row.paperId,
    examId: row.examId,
    itemId: row.itemId,
    studentAlias: row.studentAlias,
    region: row.region,
    ...(row.cropKey ? { cropKey: row.cropKey } : {}),
    ocrText: row.ocrText,
    status: row.status,
  });
  if (!parsed.success) throw new ApiError(500, "response row does not match the shared contract");
  return { response: parsed.data, maxScore: row.maxScore };
}

async function releaseClaim(stub: DurableObjectStub, graderId: string, responseId: string): Promise<void> {
  await stub
    .fetch("https://internal/release", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ graderId, responseId }),
    })
    .catch(() => undefined);
}

async function claimAndLoad(
  env: Env,
  input: { examId: string; itemId: string; graderId: string },
): Promise<StudentResponse | null> {
  const stub = poolStub(env, input.examId, input.itemId);
  let { claim } = await internalJson<{ claim: PoolClaim | null }>(stub, "/claim", {
    graderId: input.graderId,
  });
  if (!claim && env.DB) {
    const pending = await env.DB.prepare(
      "SELECT id FROM responses WHERE examId = ? AND itemId = ? AND status = 'pending' ORDER BY id LIMIT 1000",
    )
      .bind(input.examId, input.itemId)
      .all<{ id: string }>();
    const responseIds = (pending.results ?? []).map((row) => row.id);
    if (responseIds.length > 0) {
      await internalJson(stub, "/enqueue", { responseIds });
      ({ claim } = await internalJson<{ claim: PoolClaim | null }>(stub, "/claim", {
        graderId: input.graderId,
      }));
    }
  }
  if (!claim) return null;
  if (!env.DB) {
    await releaseClaim(stub, input.graderId, claim.responseId);
    throw new ApiError(503, "D1 is not provisioned");
  }

  try {
    const loaded = await loadResponse(env.DB, claim.responseId);
    if (!loaded) throw new ApiError(404, "claimed response is missing from D1");
    const lockedAt = Date.now();
    await env.DB.batch([
      env.DB.prepare("UPDATE responses SET status = 'locked' WHERE id = ?").bind(claim.responseId),
      env.DB.prepare(
        `INSERT INTO assignments (id, responseId, graderId, state, lockedAt)
         VALUES (?, ?, ?, 'locked', ?)
         ON CONFLICT(responseId, graderId) DO UPDATE SET
           state = 'locked', score = NULL, lockedAt = excluded.lockedAt, gradedAt = NULL`,
      ).bind(`${claim.responseId}:${input.graderId}`, claim.responseId, input.graderId, lockedAt),
    ]);
    return { ...loaded.response, status: "locked" };
  } catch (error) {
    await releaseClaim(stub, input.graderId, claim.responseId);
    throw error;
  }
}

async function progressFromD1(db: D1Database, examId: string) {
  const result = await db.prepare(
    `SELECT itemId, COUNT(*) AS total,
      SUM(CASE WHEN status = 'final' THEN 1 ELSE 0 END) AS graded,
      SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
     FROM responses WHERE examId = ? GROUP BY itemId`,
  )
    .bind(examId)
    .all<ProgressRow>();
  const rows = result.results ?? [];
  return {
    examId,
    total: rows.reduce((sum, row) => sum + Number(row.total), 0),
    graded: rows.reduce((sum, row) => sum + Number(row.graded), 0),
    conflicts: rows.reduce((sum, row) => sum + Number(row.conflicts), 0),
    perItem: Object.fromEntries(
      rows.map((row) => [
        row.itemId,
        { total: Number(row.total), graded: Number(row.graded) },
      ]),
    ),
    updatedAt: Date.now(),
  };
}

async function metricsFromD1(db: D1Database, examId: string) {
  const [statusRows, itemRows, graderRows] = await Promise.all([
    db
      .prepare("SELECT status, COUNT(*) AS n FROM responses WHERE examId = ? GROUP BY status")
      .bind(examId)
      .all<{ status: string; n: number }>(),
    db
      .prepare(
        `SELECT itemId, COUNT(*) AS total,
          SUM(CASE WHEN status = 'final' THEN 1 ELSE 0 END) AS graded,
          SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
         FROM responses WHERE examId = ? GROUP BY itemId`,
      )
      .bind(examId)
      .all<{ itemId: string; total: number; graded: number; conflicts: number }>(),
    db
      .prepare(
        `SELECT g.graderId AS graderId, COUNT(*) AS graded,
          SUM(CASE WHEN r.status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
         FROM grades g JOIN responses r ON r.id = g.responseId
         WHERE r.examId = ? GROUP BY g.graderId ORDER BY graded DESC`,
      )
      .bind(examId)
      .all<{ graderId: string; graded: number; conflicts: number }>(),
  ]);

  return {
    examId,
    byStatus: Object.fromEntries(
      (statusRows.results ?? []).map((row) => [row.status, Number(row.n)]),
    ),
    perItem: Object.fromEntries(
      (itemRows.results ?? []).map((row) => [
        row.itemId,
        { total: Number(row.total), graded: Number(row.graded), conflicts: Number(row.conflicts) },
      ]),
    ),
    graders: (graderRows.results ?? []).map((row) => ({
      graderId: row.graderId,
      graded: Number(row.graded),
      conflicts: Number(row.conflicts),
    })),
    conflicts: (itemRows.results ?? []).reduce((sum, row) => sum + Number(row.conflicts), 0),
    updatedAt: Date.now(),
  };
}

function waitUntil(context: { waitUntil(promise: Promise<unknown>): void }, promise: Promise<unknown>): void {
  context.waitUntil(
    promise.catch((error) => {
      logEvent("background.error", { error: error instanceof Error ? error.message : String(error) });
    }),
  );
}

app.onError((error) => {
  const status = error instanceof ApiError ? error.status : 500;
  return Response.json(
    { error: error instanceof Error ? error.message : "internal server error" },
    { status },
  );
});

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "exam-api",
    bindings: {
      d1: Boolean(c.env.DB),
      cache: Boolean(c.env.CACHE),
      scans: Boolean(c.env.SCANS),
      workflows: Boolean(c.env.INGESTION && c.env.PUBLISH),
    },
  }),
);
app.get("/api/health", (c) => c.redirect("/health", 307));

app.post("/api/ingest", async (c) => {
  try {
    const accepted = await acceptIngestion(c.req.raw, c.env);
    return c.json({ paperId: accepted.paperId }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "ingestion failed";
    throw new ApiError(message.includes("required") ? 400 : 500, message);
  }
});

app.post("/api/grade/claim", async (c) => {
  const parsed = gradeClaimRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid claim request", issues: parsed.error.issues }, 400);

  const response = await claimAndLoad(c.env, parsed.data);
  if (response) {
    writeMetric(c.env, "claim", { examId: parsed.data.examId, itemId: parsed.data.itemId });
    waitUntil(
      c.executionCtx,
      appendAudit(c.env, {
        actor: parsed.data.graderId,
        action: "response.claimed",
        entityType: "response",
        entityId: response.id,
      }),
    );
  }
  return c.json({ response });
});

app.post("/api/grade/submit", async (c) => {
  const parsed = gradeSubmitRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid submit request", issues: parsed.error.issues }, 400);
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");

  const loaded = await loadResponse(c.env.DB, parsed.data.responseId);
  if (!loaded) throw new ApiError(404, "response not found");
  const stub = poolStub(c.env, loaded.response.examId, loaded.response.itemId);
  const result = await internalJson<PoolSubmit>(stub, "/submit", {
    ...parsed.data,
    maxScore: loaded.maxScore,
    threshold: Number(c.env.CONFLICT_THRESHOLD ?? 2),
  });

  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO grades (id, responseId, graderId, score, pass) VALUES (?, ?, ?, ?, ?)",
    ).bind(`${parsed.data.responseId}:${result.pass}`, parsed.data.responseId, parsed.data.graderId, parsed.data.score, result.pass),
    c.env.DB.prepare("UPDATE responses SET status = ? WHERE id = ?").bind(result.status, parsed.data.responseId),
    c.env.DB.prepare(
      "UPDATE assignments SET state = ?, score = ?, gradedAt = ? WHERE responseId = ? AND graderId = ?",
    ).bind(result.status, parsed.data.score, Date.now(), parsed.data.responseId, parsed.data.graderId),
  ]);

  if (!result.idempotent) {
    const terminal = result.status === "final" || result.status === "conflict";
    if (terminal) {
      const progress = c.env.PROGRESS.get(c.env.PROGRESS.idFromName(loaded.response.examId));
      await internalJson(
        progress,
        `/delta?examId=${encodeURIComponent(loaded.response.examId)}`,
        {
          examId: loaded.response.examId,
          graded: result.status === "final" ? 1 : 0,
          conflicts: result.status === "conflict" ? 1 : 0,
          itemId: loaded.response.itemId,
          itemGraded: result.status === "final" ? 1 : 0,
        },
      );
    }
    writeMetric(c.env, result.status === "conflict" ? "conflict" : "grade", {
      examId: loaded.response.examId,
      itemId: loaded.response.itemId,
      value: parsed.data.score,
    });
    waitUntil(
      c.executionCtx,
      appendAudit(c.env, {
        actor: parsed.data.graderId,
        action: "response.graded",
        entityType: "response",
        entityId: parsed.data.responseId,
        payload: { pass: result.pass, status: result.status, score: parsed.data.score },
      }),
    );
  }

  const next = result.idempotent
    ? null
    : await claimAndLoad(c.env, {
        examId: loaded.response.examId,
        itemId: loaded.response.itemId,
        graderId: parsed.data.graderId,
      });
  return c.json({ ok: true, ...(next ? { next } : {}) });
});

app.post("/api/grade/resolve", async (c) => {
  const parsed = gradeResolveRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid resolve request", issues: parsed.error.issues }, 400);
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");

  const loaded = await loadResponse(c.env.DB, parsed.data.responseId);
  if (!loaded) throw new ApiError(404, "response not found");
  if (loaded.response.status !== "conflict") {
    throw new ApiError(409, "only a conflicted response can be resolved");
  }

  const stub = poolStub(c.env, loaded.response.examId, loaded.response.itemId);
  const result = await internalJson<PoolResolve>(stub, "/resolve", {
    ...parsed.data,
    maxScore: loaded.maxScore,
  });

  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO grades (id, responseId, graderId, score, pass) VALUES (?, ?, ?, ?, 3)",
    ).bind(`${parsed.data.responseId}:3`, parsed.data.responseId, parsed.data.graderId, parsed.data.score),
    c.env.DB.prepare("UPDATE responses SET status = 'final' WHERE id = ?").bind(parsed.data.responseId),
    c.env.DB.prepare(
      `INSERT INTO assignments (id, responseId, graderId, state, score, gradedAt)
       VALUES (?, ?, ?, 'final', ?, ?)
       ON CONFLICT(responseId, graderId) DO UPDATE SET
         state = 'final', score = excluded.score, gradedAt = excluded.gradedAt`,
    ).bind(
      `${parsed.data.responseId}:${parsed.data.graderId}`,
      parsed.data.responseId,
      parsed.data.graderId,
      parsed.data.score,
      Date.now(),
    ),
  ]);

  if (!result.idempotent) {
    const progress = c.env.PROGRESS.get(c.env.PROGRESS.idFromName(loaded.response.examId));
    await internalJson(progress, `/delta?examId=${encodeURIComponent(loaded.response.examId)}`, {
      examId: loaded.response.examId,
      graded: 1,
      conflicts: -1,
      itemId: loaded.response.itemId,
      itemGraded: 1,
    });
    writeMetric(c.env, "grade", {
      examId: loaded.response.examId,
      itemId: loaded.response.itemId,
      value: parsed.data.score,
    });
    waitUntil(
      c.executionCtx,
      appendAudit(c.env, {
        actor: parsed.data.graderId,
        action: "conflict.resolved",
        entityType: "response",
        entityId: parsed.data.responseId,
        payload: { pass: 3, status: "final", score: parsed.data.score, scores: result.scores },
      }),
    );
  }

  return c.json({ ok: true, status: "final" as const, scores: result.scores });
});

app.get("/api/progress", async (c) => {
  const parsed = progressRequestSchema.safeParse({ examId: c.req.query("examId") });
  if (!parsed.success) return c.json({ error: "examId is required" }, 400);
  const cacheKey = `progress:${parsed.data.examId}`;
  const cached = await c.env.CACHE?.get(cacheKey, "json");
  const cachedSnapshot = progressSnapshotSchema.safeParse(cached);
  if (cachedSnapshot.success) return c.json(cachedSnapshot.data);

  const progress = c.env.PROGRESS.get(c.env.PROGRESS.idFromName(parsed.data.examId));
  const snapshot = await internalJson<unknown>(
    progress,
    `/snapshot?examId=${encodeURIComponent(parsed.data.examId)}`,
  );
  const validated = progressSnapshotSchema.safeParse(snapshot);
  if (!validated.success) throw new ApiError(502, "progress snapshot is invalid");
  if (validated.data.total === 0 && c.env.DB) {
    const baseline = await progressFromD1(c.env.DB, parsed.data.examId);
    const checkedBaseline = progressSnapshotSchema.parse(baseline);
    const response = await progress.fetch(
      `https://progress.internal/snapshot?examId=${encodeURIComponent(parsed.data.examId)}`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(checkedBaseline),
      },
    );
    if (!response.ok) throw new ApiError(502, "progress baseline initialization failed");
    return c.json(checkedBaseline);
  }
  return c.json(validated.data);
});

app.get("/api/ws", async (c) => {
  const parsed = progressRequestSchema.safeParse({ examId: c.req.query("examId") });
  if (!parsed.success) return c.json({ error: "examId is required" }, 400);
  const progress = c.env.PROGRESS.get(c.env.PROGRESS.idFromName(parsed.data.examId));
  return progress.fetch(
    new Request(
      `https://progress.internal/websocket?examId=${encodeURIComponent(parsed.data.examId)}`,
      { headers: c.req.raw.headers },
    ),
  );
});

app.get("/api/metrics", async (c) => {
  const parsed = metricsRequestSchema.safeParse({ examId: c.req.query("examId") });
  if (!parsed.success) return c.json({ error: "examId is required" }, 400);
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");
  const metrics = await metricsFromD1(c.env.DB, parsed.data.examId);
  const validated = metricsResponseSchema.safeParse(metrics);
  if (!validated.success) throw new ApiError(500, "metrics payload does not match the contract");
  return c.json(validated.data);
});

app.post("/api/publish", async (c) => {
  const parsed = publishRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid publish request", issues: parsed.error.issues }, 400);
  if (c.env.PUBLISH) {
    await c.env.PUBLISH.create({
      id: `publish-${parsed.data.examId}-${Date.now()}`,
      params: parsed.data,
    });
  }
  return c.json({ ok: true, pdfCount: 0 }, 202);
});

app.get("/api/results", async (c): Promise<Response> => {
  const parsed = resultsRequestSchema.safeParse({
    examNumber: c.req.query("examNumber"),
    token: c.req.query("token"),
  });
  if (!parsed.success) return c.json({ error: "examNumber and token are required" }, 400);

  const turnstile = await verifyTurnstile(
    c.env,
    parsed.data.token,
    c.req.header("CF-Connecting-IP"),
  );
  if (!turnstile.verified) return c.json({ error: "Turnstile verification failed" }, 403);

  const cacheKey = `result:${parsed.data.examNumber}`;
  const cached = await c.env.CACHE?.get(cacheKey, "json");
  const cachedResult = resultsResponseSchema.safeParse(cached);
  if (cachedResult.success) return c.json(cachedResult.data);

  if (!c.env.DB) {
    return c.json({
      student: { examNumber: parsed.data.examNumber, status: "provisioning-pending" },
      grades: [],
      pdfUrl: `/results/${encodeURIComponent(parsed.data.examNumber)}.pdf`,
    });
  }

  const student = await c.env.DB.prepare(
    "SELECT id, name, alias, examNumber FROM students WHERE examNumber = ?",
  )
    .bind(parsed.data.examNumber)
    .first<Record<string, string>>();
  if (!student) throw new ApiError(404, "student not found");
  const grades = await c.env.DB.prepare(
    `SELECT e.subject, i.number AS itemNumber, g.score, g.pass, r.status
     FROM grades g
     JOIN responses r ON r.id = g.responseId
     JOIN items i ON i.id = r.itemId
     JOIN exams e ON e.id = r.examId
     JOIN papers p ON p.id = r.paperId
     JOIN students s ON s.id = p.studentId
     WHERE s.examNumber = ?
     ORDER BY e.subject, i.number, g.pass`,
  )
    .bind(parsed.data.examNumber)
    .all<Record<string, string | number>>();
  const result = {
    student,
    grades: grades.results ?? [],
    pdfUrl: `/results/${encodeURIComponent(parsed.data.examNumber)}.pdf`,
  };
  await c.env.CACHE?.put(cacheKey, JSON.stringify(result), { expirationTtl: 300 });
  return c.json(result);
});

app.post("/api/admin/logpush/audit", async (c) => {
  const result = await ensureAuditLogpushJob(c.env);
  return c.json(result, result.configured ? 200 : 503);
});

app.get("/api/audit/verify", async (c) => {
  const audit = c.env.AUDIT.get(c.env.AUDIT.idFromName("global"));
  const result = await internalJson<unknown>(audit, "/verify");
  const parsed = auditVerifyResponseSchema.safeParse(result);
  if (!parsed.success) throw new ApiError(502, "audit verification response is invalid");
  return c.json(parsed.data);
});

app.all("*", (c) => c.env.ASSETS?.fetch(c.req.raw) ?? c.json({ error: "not found" }, 404));

type QueueCapableApp = typeof app & { queue: typeof handleQueue };
(app as QueueCapableApp).queue = handleQueue;

export { AuditDO, GradingPoolDO, ProgressDO } from "./do";
export { IngestionWorkflow, PublishWorkflow } from "./workflows";
export default app;
