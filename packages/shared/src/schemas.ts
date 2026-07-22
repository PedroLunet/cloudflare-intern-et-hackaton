import { z } from "zod";

import type {
  Assignment,
  AuditEntry,
  Exam,
  Item,
  ProgressSnapshot,
  StudentResponse,
} from "./types.js";

const idSchema = z.string().min(1);
const countSchema = z.number().int().nonnegative();
const scoreSchema = z.number().nonnegative();

export const roleSchema = z.enum(["teacher", "senior", "ministry"]);
export const paperStatusSchema = z.enum(["uploaded", "processing", "ready", "error"]);
export const responseStatusSchema = z.enum([
  "pending",
  "locked",
  "graded",
  "double",
  "conflict",
  "final",
]);

export const examSchema: z.ZodType<Exam> = z
  .object({
    id: idSchema,
    subject: z.string().min(1),
    code: z.string().min(1),
    phase: z.string().min(1),
    examDate: z.string().min(1),
  })
  .strict();

export const itemSchema: z.ZodType<Item> = z
  .object({
    id: idSchema,
    examId: idSchema,
    number: z.number().int().positive(),
    maxScore: scoreSchema,
    rubric: z.string(),
    anchors: z.array(
      z
        .object({
          answer: z.string(),
          score: scoreSchema,
        })
        .strict(),
    ),
  })
  .strict();

export const studentResponseSchema: z.ZodType<StudentResponse> = z
  .object({
    id: idSchema,
    paperId: idSchema,
    examId: idSchema,
    itemId: idSchema,
    studentAlias: z.string(),
    region: z.string(),
    cropKey: z.string().optional(),
    ocrText: z.string(),
    status: responseStatusSchema,
  })
  .strict();

export const assignmentSchema: z.ZodType<Assignment> = z
  .object({
    id: idSchema,
    responseId: idSchema,
    graderId: idSchema,
    state: responseStatusSchema,
    score: scoreSchema.optional(),
    lockedAt: countSchema.optional(),
    gradedAt: countSchema.optional(),
  })
  .strict();

const itemProgressSchema = z
  .object({
    total: countSchema,
    graded: countSchema,
  })
  .strict();

export const progressSnapshotSchema: z.ZodType<ProgressSnapshot> = z
  .object({
    examId: idSchema,
    total: countSchema,
    graded: countSchema,
    conflicts: countSchema,
    perItem: z.record(z.string(), itemProgressSchema),
    updatedAt: countSchema,
  })
  .strict();

export const auditEntrySchema: z.ZodType<AuditEntry> = z
  .object({
    seq: countSchema,
    ts: countSchema,
    actor: z.string(),
    action: z.string(),
    entityType: z.string(),
    entityId: idSchema,
    thisHash: z.string(),
    prevHash: z.string(),
  })
  .strict();

export const ingestRequestSchema = z
  .object({
    scan: z.custom<File>(
      (value) => typeof File !== "undefined" && value instanceof File,
      "scan must be a file",
    ),
  })
  .strict();
export const ingestResponseSchema = z.object({ paperId: idSchema }).strict();

export const gradeClaimRequestSchema = z
  .object({
    examId: idSchema,
    itemId: idSchema,
    graderId: idSchema,
  })
  .strict();
export const gradeClaimResponseSchema = z
  .object({ response: studentResponseSchema.nullable() })
  .strict();

export const gradeSubmitRequestSchema = z
  .object({
    responseId: idSchema,
    graderId: idSchema,
    score: scoreSchema,
  })
  .strict();
export const gradeSubmitResponseSchema = z
  .object({
    ok: z.boolean(),
    next: studentResponseSchema.optional(),
  })
  .strict();

export const gradeResolveRequestSchema = z
  .object({
    responseId: idSchema,
    graderId: idSchema, // senior resolving the conflict
    score: scoreSchema,
  })
  .strict();
export const gradeResolveResponseSchema = z
  .object({
    ok: z.boolean(),
    status: z.literal("final"),
    scores: z.array(scoreSchema),
  })
  .strict();

export const progressRequestSchema = z.object({ examId: idSchema }).strict();
export const progressResponseSchema = progressSnapshotSchema;

export const metricsRequestSchema = z.object({ examId: idSchema }).strict();
export const metricsResponseSchema = z
  .object({
    examId: idSchema,
    byStatus: z.record(responseStatusSchema, countSchema),
    perItem: z.record(
      z.string(),
      z.object({ total: countSchema, graded: countSchema, conflicts: countSchema }).strict(),
    ),
    graders: z.array(
      z.object({ graderId: idSchema, graded: countSchema, conflicts: countSchema }).strict(),
    ),
    conflicts: countSchema,
    updatedAt: countSchema,
  })
  .strict();

export const progressWebSocketRequestSchema = progressRequestSchema;
export const progressWebSocketResponseSchema = progressSnapshotSchema;

export const publishRequestSchema = z.object({ examId: idSchema }).strict();
export const publishResponseSchema = z
  .object({
    ok: z.boolean(),
    pdfCount: countSchema,
  })
  .strict();

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

const jsonObjectSchema = z.record(z.string(), jsonValueSchema);

export const resultsRequestSchema = z
  .object({
    examNumber: z.string().min(1),
    token: z.string().min(1),
  })
  .strict();
export const resultsResponseSchema = z
  .object({
    student: jsonObjectSchema,
    grades: z.array(jsonObjectSchema),
    pdfUrl: z.string().min(1),
  })
  .strict();

export const auditVerifyRequestSchema = z.object({}).strict();
export const auditVerifyResponseSchema = z
  .object({
    head: z.string(),
    valid: z.boolean(),
    count: countSchema,
  })
  .strict();

export const apiSchemas = {
  ingest: { request: ingestRequestSchema, response: ingestResponseSchema },
  gradeClaim: { request: gradeClaimRequestSchema, response: gradeClaimResponseSchema },
  gradeSubmit: { request: gradeSubmitRequestSchema, response: gradeSubmitResponseSchema },
  gradeResolve: { request: gradeResolveRequestSchema, response: gradeResolveResponseSchema },
  progress: { request: progressRequestSchema, response: progressResponseSchema },
  progressWebSocket: {
    request: progressWebSocketRequestSchema,
    response: progressWebSocketResponseSchema,
  },
  metrics: { request: metricsRequestSchema, response: metricsResponseSchema },
  publish: { request: publishRequestSchema, response: publishResponseSchema },
  results: { request: resultsRequestSchema, response: resultsResponseSchema },
  auditVerify: { request: auditVerifyRequestSchema, response: auditVerifyResponseSchema },
} as const;

export type IngestRequest = z.infer<typeof ingestRequestSchema>;
export type IngestResponse = z.infer<typeof ingestResponseSchema>;
export type GradeClaimRequest = z.infer<typeof gradeClaimRequestSchema>;
export type GradeClaimResponse = z.infer<typeof gradeClaimResponseSchema>;
export type GradeSubmitRequest = z.infer<typeof gradeSubmitRequestSchema>;
export type GradeSubmitResponse = z.infer<typeof gradeSubmitResponseSchema>;
export type GradeResolveRequest = z.infer<typeof gradeResolveRequestSchema>;
export type GradeResolveResponse = z.infer<typeof gradeResolveResponseSchema>;
export type ProgressRequest = z.infer<typeof progressRequestSchema>;
export type MetricsRequest = z.infer<typeof metricsRequestSchema>;
export type MetricsResponse = z.infer<typeof metricsResponseSchema>;
export type PublishRequest = z.infer<typeof publishRequestSchema>;
export type PublishResponse = z.infer<typeof publishResponseSchema>;
export type ResultsRequest = z.infer<typeof resultsRequestSchema>;
export type ResultsResponse = z.infer<typeof resultsResponseSchema>;
export type AuditVerifyResponse = z.infer<typeof auditVerifyResponseSchema>;
