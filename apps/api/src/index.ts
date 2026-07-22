import {
  auditVerifyResponseSchema,
  gradeClaimRequestSchema,
  gradeResolveRequestSchema,
  gradeSubmitRequestSchema,
  gradingContextResponseSchema,
  liveDashboardResponseSchema,
  opsDashboardResponseSchema,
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
import { requireAccess, type ApiAppEnv } from "./services/access";
import { verifyTurnstile } from "./services/delivery";
import { correctedPdfKey } from "./workflows/publication";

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
  subject: string;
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

interface CompletionRow {
  id: string;
  name: string;
  detail: string;
  papers: number;
  total: number;
  graded: number;
  conflicts: number;
}

interface PaperSummaryRow {
  total: number;
  uploaded: number;
  processing: number;
  ready: number;
  error: number;
}

interface GradingSummaryRow {
  total: number;
  graded: number;
  conflicts: number;
}

interface OpsSchoolRow {
  id: string;
  name: string;
  region: string;
  papers: number;
  ready: number;
  totalResponses: number;
  gradedResponses: number;
}

interface IncidentRow {
  id: string;
  ts: number;
  type: "pipeline" | "security" | "integrity" | "deadline" | "delivery";
  message: string;
  severity: "info" | "warning" | "critical";
  resolved: number;
}

interface ResultStudentRow {
  name: string;
  examNumber: string;
  school: string;
}

interface ResultGradeRow {
  examId: string;
  subject: string;
  code: string;
  grade: number;
  max: number;
  status: string;
}

interface ResultPaperRow {
  id: string;
  examId: string;
}

interface GradingContextRow {
  examId: string;
  subject: string;
  code: string;
  phase: string;
  examDate: string;
  itemId: string;
  itemNumber: number;
  maxScore: number;
  rubric: string;
  anchors: string;
  pending: number;
}

interface GraderAccessRow {
  role: "teacher" | "senior" | "ministry";
  subjects: string;
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const app = new Hono<ApiAppEnv>();

app.use("/api/ingest", requireAccess);
app.use("/api/grade/*", requireAccess);
app.use("/api/progress", requireAccess);
app.use("/api/live", requireAccess);
app.use("/api/ops", requireAccess);
app.use("/api/ws", requireAccess);
app.use("/api/scan", requireAccess);
app.use("/api/metrics", requireAccess);
app.use("/api/admin/*", requireAccess);
app.use("/api/publish", requireAccess);
app.use("/api/audit/*", requireAccess);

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

async function loadResponse(db: D1Database, responseId: string): Promise<{ response: StudentResponse; maxScore: number; subject: string } | null> {
  const row = await db
    .prepare(
      `SELECT r.id, r.paperId, r.examId, r.itemId, s.alias AS studentAlias,
        sch.region, r.cropKey, r.ocrText, r.status, i.maxScore, e.subject
       FROM responses r
       JOIN papers p ON p.id = r.paperId
       JOIN students s ON s.id = p.studentId
       JOIN schools sch ON sch.id = s.schoolId
       JOIN items i ON i.id = r.itemId
       JOIN exams e ON e.id = r.examId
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
  return { response: parsed.data, maxScore: row.maxScore, subject: row.subject };
}

async function loadGraderAccess(db: D1Database, graderId: string): Promise<{ role: GraderAccessRow["role"]; subjects: string[] }> {
  const row = await db.prepare("SELECT role, subjects FROM graders WHERE id = ?").bind(graderId).first<GraderAccessRow>();
  if (!row) throw new ApiError(403, "authenticated identity is not provisioned as a grader");
  const subjects = JSON.parse(row.subjects) as unknown;
  if (!Array.isArray(subjects) || subjects.some((subject) => typeof subject !== "string")) {
    throw new ApiError(500, "grader subject permissions are invalid");
  }
  return { role: row.role, subjects };
}

function canGradeSubject(grader: { role: GraderAccessRow["role"]; subjects: string[] }, subject: string): boolean {
  return grader.role === "ministry" || grader.subjects.includes(subject);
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

const healthResponse = (env: Env) => ({
    ok: true,
    service: "exam-api",
    bindings: {
      d1: Boolean(env.DB),
      cache: Boolean(env.CACHE),
      scans: Boolean(env.SCANS),
      workflows: Boolean(env.INGESTION && env.PUBLISH),
    },
  });
app.get("/health", (c) => c.json(healthResponse(c.env)));
app.get("/api/health", (c) => c.json(healthResponse(c.env)));

app.post("/api/ingest", async (c) => {
  if (!c.env.INGESTION) throw new ApiError(503, "ingestion workflow is not provisioned");
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");
  const operator = await loadGraderAccess(c.env.DB, c.get("accessSubject"));
  if (operator.role !== "ministry") throw new ApiError(403, "ministry access is required");
  try {
    const accepted = await acceptIngestion(c.req.raw, c.env);
    return c.json({ paperId: accepted.paperId }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "ingestion failed";
    throw new ApiError(message.includes("required") ? 400 : 500, message);
  }
});

app.get("/api/grade/context", async (c) => {
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");
  const grader = await loadGraderAccess(c.env.DB, c.get("accessSubject"));
  const result = await c.env.DB.prepare(
    `SELECT e.id AS examId, e.subject, e.code, e.phase, e.examDate,
       i.id AS itemId, i.number AS itemNumber, i.maxScore, i.rubric, i.anchors,
       SUM(CASE WHEN r.status IN ('pending', 'double') THEN 1 ELSE 0 END) AS pending
     FROM items i
     JOIN exams e ON e.id = i.examId
     LEFT JOIN responses r ON r.itemId = i.id
     GROUP BY e.id, e.subject, e.code, e.phase, e.examDate, i.id, i.number, i.maxScore, i.rubric, i.anchors
     ORDER BY e.examDate DESC, e.code, i.number`,
  ).all<GradingContextRow>();
  const queues = (result.results ?? []).filter((row) => canGradeSubject(grader, row.subject)).map((row) => ({
    exam: {
      id: row.examId,
      subject: row.subject,
      code: row.code,
      phase: row.phase,
      examDate: row.examDate,
    },
    item: {
      id: row.itemId,
      examId: row.examId,
      number: Number(row.itemNumber),
      maxScore: Number(row.maxScore),
      rubric: row.rubric,
      anchors: JSON.parse(row.anchors) as unknown,
    },
    pending: Number(row.pending),
  }));
  return c.json(gradingContextResponseSchema.parse({ queues }));
});

app.post("/api/grade/claim", async (c) => {
  const parsed = gradeClaimRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid claim request", issues: parsed.error.issues }, 400);
  const claim = { ...parsed.data, graderId: c.get("accessSubject") };
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");
  const [grader, item] = await Promise.all([
    loadGraderAccess(c.env.DB, claim.graderId),
    c.env.DB.prepare(
      "SELECT e.subject FROM items i JOIN exams e ON e.id = i.examId WHERE i.id = ? AND i.examId = ?",
    ).bind(claim.itemId, claim.examId).first<{ subject: string }>(),
  ]);
  if (!item) throw new ApiError(404, "grading item not found");
  if (!canGradeSubject(grader, item.subject)) throw new ApiError(403, "grader is not authorized for this subject");

  const response = await claimAndLoad(c.env, claim);
  if (response) {
    writeMetric(c.env, "claim", { examId: claim.examId, itemId: claim.itemId });
    waitUntil(
      c.executionCtx,
      appendAudit(c.env, {
        actor: claim.graderId,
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
  const submission = { ...parsed.data, graderId: c.get("accessSubject") };
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");

  const loaded = await loadResponse(c.env.DB, submission.responseId);
  if (!loaded) throw new ApiError(404, "response not found");
  const grader = await loadGraderAccess(c.env.DB, submission.graderId);
  if (!canGradeSubject(grader, loaded.subject)) throw new ApiError(403, "grader is not authorized for this subject");
  const stub = poolStub(c.env, loaded.response.examId, loaded.response.itemId);
  const result = await internalJson<PoolSubmit>(stub, "/submit", {
    ...submission,
    maxScore: loaded.maxScore,
    threshold: Number(c.env.CONFLICT_THRESHOLD ?? 2),
  });

  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO grades (id, responseId, graderId, score, pass) VALUES (?, ?, ?, ?, ?)",
    ).bind(`${submission.responseId}:${result.pass}`, submission.responseId, submission.graderId, submission.score, result.pass),
    c.env.DB.prepare("UPDATE responses SET status = ? WHERE id = ?").bind(result.status, submission.responseId),
    c.env.DB.prepare(
      "UPDATE assignments SET state = ?, score = ?, gradedAt = ? WHERE responseId = ? AND graderId = ?",
    ).bind(result.status, submission.score, Date.now(), submission.responseId, submission.graderId),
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
      value: submission.score,
    });
    waitUntil(
      c.executionCtx,
      appendAudit(c.env, {
        actor: submission.graderId,
        action: "response.graded",
        entityType: "response",
        entityId: submission.responseId,
        payload: { pass: result.pass, status: result.status, score: submission.score },
      }),
    );
  }

  const next = result.idempotent
    ? null
    : await claimAndLoad(c.env, {
        examId: loaded.response.examId,
        itemId: loaded.response.itemId,
        graderId: submission.graderId,
      });
  return c.json({ ok: true, ...(next ? { next } : {}) });
});

app.post("/api/grade/resolve", async (c) => {
  const parsed = gradeResolveRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid resolve request", issues: parsed.error.issues }, 400);
  const resolution = { ...parsed.data, graderId: c.get("accessSubject") };
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");

  const loaded = await loadResponse(c.env.DB, resolution.responseId);
  if (!loaded) throw new ApiError(404, "response not found");
  if (loaded.response.status !== "conflict") {
    throw new ApiError(409, "only a conflicted response can be resolved");
  }
  const grader = await loadGraderAccess(c.env.DB, resolution.graderId);
  if ((grader.role !== "senior" && grader.role !== "ministry") || !canGradeSubject(grader, loaded.subject)) {
    throw new ApiError(403, "grader is not authorized to resolve this conflict");
  }

  const stub = poolStub(c.env, loaded.response.examId, loaded.response.itemId);
  const result = await internalJson<PoolResolve>(stub, "/resolve", {
    ...resolution,
    maxScore: loaded.maxScore,
  });

  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT OR IGNORE INTO grades (id, responseId, graderId, score, pass) VALUES (?, ?, ?, ?, 3)",
    ).bind(`${resolution.responseId}:3`, resolution.responseId, resolution.graderId, resolution.score),
    c.env.DB.prepare("UPDATE responses SET status = 'final' WHERE id = ?").bind(resolution.responseId),
    c.env.DB.prepare(
      `INSERT INTO assignments (id, responseId, graderId, state, score, gradedAt)
       VALUES (?, ?, ?, 'final', ?, ?)
       ON CONFLICT(responseId, graderId) DO UPDATE SET
         state = 'final', score = excluded.score, gradedAt = excluded.gradedAt`,
    ).bind(
      `${resolution.responseId}:${resolution.graderId}`,
      resolution.responseId,
      resolution.graderId,
      resolution.score,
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
      value: resolution.score,
    });
    waitUntil(
      c.executionCtx,
      appendAudit(c.env, {
        actor: resolution.graderId,
        action: "conflict.resolved",
        entityType: "response",
        entityId: resolution.responseId,
        payload: { pass: 3, status: "final", score: resolution.score, scores: result.scores },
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

app.get("/api/live", async (c) => {
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");

  const [examResult, regionResult] = await Promise.all([
    c.env.DB.prepare(
      `SELECT e.id, e.subject AS name, 'Code ' || e.code AS detail,
        COUNT(DISTINCT p.id) AS papers,
        COUNT(r.id) AS total,
        SUM(CASE WHEN r.status = 'final' THEN 1 ELSE 0 END) AS graded,
        SUM(CASE WHEN r.status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
       FROM exams e
       LEFT JOIN papers p ON p.examId = e.id
       LEFT JOIN responses r ON r.paperId = p.id
       GROUP BY e.id, e.subject, e.code
       ORDER BY e.subject`,
    ).all<CompletionRow>(),
    c.env.DB.prepare(
      `SELECT sch.region AS id, sch.region AS name,
        COUNT(DISTINCT p.id) || ' papers' AS detail,
        COUNT(DISTINCT p.id) AS papers,
        COUNT(r.id) AS total,
        SUM(CASE WHEN r.status = 'final' THEN 1 ELSE 0 END) AS graded,
        SUM(CASE WHEN r.status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
       FROM schools sch
       LEFT JOIN students s ON s.schoolId = sch.id
       LEFT JOIN papers p ON p.studentId = s.id
       LEFT JOIN responses r ON r.paperId = p.id
       GROUP BY sch.region
       HAVING COUNT(DISTINCT p.id) > 0
       ORDER BY sch.region`,
    ).all<CompletionRow>(),
  ]);

  const normalize = (row: CompletionRow) => ({
    ...row,
    papers: Number(row.papers),
    total: Number(row.total),
    graded: Number(row.graded),
    conflicts: Number(row.conflicts),
  });
  const byExam = (examResult.results ?? []).map(normalize);
  const byRegion = (regionResult.results ?? []).map(normalize);
  return c.json(liveDashboardResponseSchema.parse({
    paperCount: byExam.reduce((sum, row) => sum + row.papers, 0),
    examCount: byExam.length,
    regionCount: byRegion.length,
    byExam,
    byRegion,
  }));
});

app.get("/api/ops", async (c) => {
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");

  const [paperResult, gradingResult, schoolResult, incidentResult] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total,
        SUM(CASE WHEN status = 'uploaded' THEN 1 ELSE 0 END) AS uploaded,
        SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) AS processing,
        SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) AS ready,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS error
       FROM papers`,
    ).first<PaperSummaryRow>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS total,
        SUM(CASE WHEN status = 'final' THEN 1 ELSE 0 END) AS graded,
        SUM(CASE WHEN status = 'conflict' THEN 1 ELSE 0 END) AS conflicts
       FROM responses`,
    ).first<GradingSummaryRow>(),
    c.env.DB.prepare(
      `SELECT sch.id, sch.name, sch.region,
        COUNT(DISTINCT p.id) AS papers,
        COUNT(DISTINCT CASE WHEN p.status = 'ready' THEN p.id END) AS ready,
        COUNT(r.id) AS totalResponses,
        SUM(CASE WHEN r.status = 'final' THEN 1 ELSE 0 END) AS gradedResponses
       FROM schools sch
       LEFT JOIN students s ON s.schoolId = sch.id
       LEFT JOIN papers p ON p.studentId = s.id
       LEFT JOIN responses r ON r.paperId = p.id
       GROUP BY sch.id, sch.name, sch.region
       HAVING COUNT(DISTINCT p.id) > 0
       ORDER BY sch.name`,
    ).all<OpsSchoolRow>(),
    c.env.DB.prepare(
      "SELECT id, ts, type, message, severity, resolved FROM incidents ORDER BY ts DESC LIMIT 20",
    ).all<IncidentRow>(),
  ]);

  const papers = Object.fromEntries(
    (["total", "uploaded", "processing", "ready", "error"] as const).map((key) => [key, Number(paperResult?.[key] ?? 0)]),
  );
  const grading = {
    total: Number(gradingResult?.total ?? 0),
    graded: Number(gradingResult?.graded ?? 0),
    conflicts: Number(gradingResult?.conflicts ?? 0),
  };
  const schools = (schoolResult.results ?? []).map((row) => ({
    ...row,
    papers: Number(row.papers),
    ready: Number(row.ready),
    totalResponses: Number(row.totalResponses),
    gradedResponses: Number(row.gradedResponses),
  }));
  const incidents = (incidentResult.results ?? []).map((row) => ({ ...row, ts: Number(row.ts), resolved: Boolean(row.resolved) }));

  return c.json(opsDashboardResponseSchema.parse({ papers, grading, schools, incidents }));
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

app.get("/api/scan", async (c) => {
  const key = c.req.query("key");
  if (!key) throw new ApiError(400, "scan key is required");
  const object = await c.env.SCANS?.get(key);
  if (!object) throw new ApiError(404, "scan is not available");
  return new Response(object.body, {
    headers: {
      "cache-control": "private, no-store",
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
    },
  });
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
  if (!c.env.PUBLISH) throw new ApiError(503, "publication workflow is not provisioned");
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");
  const operator = await loadGraderAccess(c.env.DB, c.get("accessSubject"));
  if (operator.role !== "ministry") throw new ApiError(403, "ministry access is required");
  await c.env.PUBLISH.create({
    id: `publish-${parsed.data.examId}-${Date.now()}`,
    params: parsed.data,
  });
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

  if (!c.env.DB) {
    throw new ApiError(503, "D1 is not provisioned");
  }
  if (!c.env.CACHE) throw new ApiError(503, "KV is not provisioned");

  const student = await c.env.DB.prepare(
    `SELECT s.name, s.examNumber, sch.name AS school
     FROM students s JOIN schools sch ON sch.id = s.schoolId
     WHERE s.examNumber = ?`,
  )
    .bind(parsed.data.examNumber)
    .first<ResultStudentRow>();
  if (!student) throw new ApiError(404, "student not found");
  const grades = await c.env.DB.prepare(
    `WITH response_scores AS (
       SELECT responseId,
         COALESCE(
           MAX(CASE WHEN pass = 3 THEN score END),
           CASE WHEN COUNT(CASE WHEN pass IN (1, 2) THEN 1 END) = 2
             THEN AVG(CASE WHEN pass IN (1, 2) THEN score END) END
         ) AS score
       FROM grades GROUP BY responseId
     )
      SELECT e.id AS examId, e.subject, e.code,
       ROUND(SUM(CASE WHEN r.status = 'final' THEN COALESCE(rs.score, 0) ELSE 0 END), 1) AS grade,
       SUM(i.maxScore) AS max,
        'Published' AS status
     FROM papers p
     JOIN students s ON s.id = p.studentId
     JOIN responses r ON r.paperId = p.id
     JOIN items i ON i.id = r.itemId
     JOIN exams e ON e.id = r.examId
     LEFT JOIN response_scores rs ON rs.responseId = r.id
     WHERE s.examNumber = ?
     GROUP BY e.id, e.subject, e.code
     ORDER BY e.subject`,
  )
    .bind(parsed.data.examNumber)
    .all<ResultGradeRow>();
  const papers = await c.env.DB.prepare(
    `SELECT p.id, p.examId FROM papers p
     JOIN students s ON s.id = p.studentId
     WHERE s.examNumber = ? ORDER BY p.examId`,
  )
    .bind(parsed.data.examNumber)
    .all<ResultPaperRow>();
  const publicationChecks = await Promise.all((papers.results ?? []).map(async (paper) => {
    const marker = await c.env.CACHE!.get<{ pdfCount?: number }>(`published:${paper.examId}`, "json");
    return marker && Number(marker.pdfCount) > 0 ? paper : null;
  }));
  const publishedPapers = publicationChecks.filter((paper): paper is ResultPaperRow => paper !== null);
  if (publishedPapers.length === 0) throw new ApiError(404, "published results not found");

  const downloadUrls = new Map<string, string>();
  await Promise.all(publishedPapers.map(async (paper) => {
    const capability = crypto.randomUUID();
    await c.env.CACHE!.put(`result-download:${capability}`, JSON.stringify(paper), { expirationTtl: 300 });
    downloadUrls.set(paper.examId, `/api/results/pdf?cap=${encodeURIComponent(capability)}`);
  }));
  const result = resultsResponseSchema.parse({
    student,
    grades: (grades.results ?? []).filter((grade) => downloadUrls.has(grade.examId)).map((grade) => ({
      subject: grade.subject,
      code: grade.code,
      grade: Number(grade.grade),
      max: Number(grade.max),
      status: grade.status,
      pdfUrl: downloadUrls.get(grade.examId),
    })),
  });
  return c.json(result);
});

app.get("/api/results/pdf", async (c) => {
  const capability = c.req.query("cap");
  if (!capability) throw new ApiError(400, "download capability is required");
  const paper = await c.env.CACHE?.get<ResultPaperRow>(`result-download:${capability}`, "json");
  if (!paper) throw new ApiError(403, "download capability is invalid or expired");
  const object = await c.env.PDFS?.get(correctedPdfKey(paper.examId, paper.id));
  if (!object) throw new ApiError(404, "corrected paper is not available");
  return new Response(object.body, {
    headers: {
      "content-disposition": `attachment; filename="corrected-${paper.id}.pdf"`,
      "content-type": object.httpMetadata?.contentType ?? "application/pdf",
    },
  });
});

app.post("/api/admin/logpush/audit", async (c) => {
  if (!c.env.DB) throw new ApiError(503, "D1 is not provisioned");
  const operator = await loadGraderAccess(c.env.DB, c.get("accessSubject"));
  if (operator.role !== "ministry") throw new ApiError(403, "ministry access is required");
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
