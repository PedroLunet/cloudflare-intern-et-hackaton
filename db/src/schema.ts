import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const roles = ["teacher", "senior", "ministry"] as const;
export const paperStatuses = ["uploaded", "processing", "ready", "error"] as const;
export const responseStatuses = [
  "pending",
  "locked",
  "graded",
  "double",
  "conflict",
  "final",
] as const;
export const examPhases = ["first", "second", "special"] as const;
export const incidentTypes = ["pipeline", "security", "integrity", "deadline", "delivery"] as const;
export const incidentSeverities = ["info", "warning", "critical"] as const;

export type Role = (typeof roles)[number];
export type PaperStatus = (typeof paperStatuses)[number];
export type ResponseStatus = (typeof responseStatuses)[number];
export type ExamPhase = (typeof examPhases)[number];
export type IncidentType = (typeof incidentTypes)[number];
export type IncidentSeverity = (typeof incidentSeverities)[number];
export type Anchor = { answer: string; score: number };

export const schools = sqliteTable(
  "schools",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    region: text("region").notNull(),
    clusterId: text("clusterId").notNull(),
  },
  (table) => [
    index("schools_region_idx").on(table.region),
    index("schools_cluster_id_idx").on(table.clusterId),
  ],
);

export const students = sqliteTable(
  "students",
  {
    id: text("id").primaryKey(),
    schoolId: text("schoolId")
      .notNull()
      .references(() => schools.id, { onDelete: "restrict", onUpdate: "cascade" }),
    name: text("name").notNull(),
    alias: text("alias").notNull(),
    guardianEmail: text("guardianEmail").notNull(),
    examNumber: text("examNumber").notNull(),
  },
  (table) => [
    index("students_school_id_idx").on(table.schoolId),
    uniqueIndex("students_alias_unique").on(table.alias),
    uniqueIndex("students_exam_number_unique").on(table.examNumber),
  ],
);

export const exams = sqliteTable(
  "exams",
  {
    id: text("id").primaryKey(),
    subject: text("subject").notNull(),
    code: text("code").notNull(),
    phase: text("phase").$type<ExamPhase>().notNull(),
    examDate: text("examDate").notNull(),
  },
  (table) => [
    uniqueIndex("exams_code_phase_date_unique").on(table.code, table.phase, table.examDate),
    index("exams_subject_date_idx").on(table.subject, table.examDate),
    check("exams_phase_check", sql`${table.phase} in ('first', 'second', 'special')`),
    check("exams_date_check", sql`${table.examDate} glob '????-??-??'`),
  ],
);

export const items = sqliteTable(
  "items",
  {
    id: text("id").primaryKey(),
    examId: text("examId")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade", onUpdate: "cascade" }),
    number: integer("number").notNull(),
    maxScore: real("maxScore").notNull(),
    rubric: text("rubric").notNull(),
    anchors: text("anchors", { mode: "json" }).$type<Anchor[]>().notNull(),
  },
  (table) => [
    uniqueIndex("items_exam_number_unique").on(table.examId, table.number),
    uniqueIndex("items_id_exam_id_unique").on(table.id, table.examId),
    check("items_number_check", sql`${table.number} > 0`),
    check("items_max_score_check", sql`${table.maxScore} > 0`),
    check(
      "items_anchors_json_check",
      sql`json_valid(${table.anchors}) and json_type(${table.anchors}) = 'array'`,
    ),
  ],
);

export const papers = sqliteTable(
  "papers",
  {
    id: text("id").primaryKey(),
    examId: text("examId")
      .notNull()
      .references(() => exams.id, { onDelete: "cascade", onUpdate: "cascade" }),
    studentId: text("studentId")
      .notNull()
      .references(() => students.id, { onDelete: "cascade", onUpdate: "cascade" }),
    scanKey: text("scanKey").notNull(),
    status: text("status").$type<PaperStatus>().notNull().default("uploaded"),
  },
  (table) => [
    uniqueIndex("papers_exam_student_unique").on(table.examId, table.studentId),
    uniqueIndex("papers_scan_key_unique").on(table.scanKey),
    uniqueIndex("papers_id_exam_id_unique").on(table.id, table.examId),
    index("papers_exam_status_idx").on(table.examId, table.status),
    index("papers_student_id_idx").on(table.studentId),
    check(
      "papers_status_check",
      sql`${table.status} in ('uploaded', 'processing', 'ready', 'error')`,
    ),
  ],
);

export const responses = sqliteTable(
  "responses",
  {
    id: text("id").primaryKey(),
    paperId: text("paperId").notNull(),
    examId: text("examId").notNull(),
    itemId: text("itemId").notNull(),
    cropKey: text("cropKey"),
    ocrText: text("ocrText").notNull(),
    embedId: text("embedId"),
    status: text("status").$type<ResponseStatus>().notNull().default("pending"),
  },
  (table) => [
    foreignKey({
      columns: [table.paperId, table.examId],
      foreignColumns: [papers.id, papers.examId],
      name: "responses_paper_exam_fk",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    foreignKey({
      columns: [table.itemId, table.examId],
      foreignColumns: [items.id, items.examId],
      name: "responses_item_exam_fk",
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    uniqueIndex("responses_paper_item_unique").on(table.paperId, table.itemId),
    uniqueIndex("responses_embed_id_unique").on(table.embedId),
    index("responses_exam_item_status_idx").on(table.examId, table.itemId, table.status),
    index("responses_paper_exam_idx").on(table.paperId, table.examId),
    index("responses_item_exam_idx").on(table.itemId, table.examId),
    check(
      "responses_status_check",
      sql`${table.status} in ('pending', 'locked', 'graded', 'double', 'conflict', 'final')`,
    ),
  ],
);

export const graders = sqliteTable(
  "graders",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    role: text("role").$type<Role>().notNull(),
    subjects: text("subjects", { mode: "json" }).$type<string[]>().notNull(),
  },
  (table) => [
    index("graders_role_idx").on(table.role),
    check("graders_role_check", sql`${table.role} in ('teacher', 'senior', 'ministry')`),
    check(
      "graders_subjects_json_check",
      sql`json_valid(${table.subjects}) and json_type(${table.subjects}) = 'array'`,
    ),
  ],
);

export const assignments = sqliteTable(
  "assignments",
  {
    id: text("id").primaryKey(),
    responseId: text("responseId")
      .notNull()
      .references(() => responses.id, { onDelete: "cascade", onUpdate: "cascade" }),
    graderId: text("graderId")
      .notNull()
      .references(() => graders.id, { onDelete: "restrict", onUpdate: "cascade" }),
    state: text("state").$type<ResponseStatus>().notNull(),
    score: real("score"),
    lockedAt: integer("lockedAt"),
    gradedAt: integer("gradedAt"),
  },
  (table) => [
    uniqueIndex("assignments_response_grader_unique").on(table.responseId, table.graderId),
    index("assignments_response_state_idx").on(table.responseId, table.state),
    index("assignments_grader_state_idx").on(table.graderId, table.state),
    check(
      "assignments_state_check",
      sql`${table.state} in ('pending', 'locked', 'graded', 'double', 'conflict', 'final')`,
    ),
    check("assignments_score_check", sql`${table.score} is null or ${table.score} >= 0`),
    check("assignments_locked_at_check", sql`${table.lockedAt} is null or ${table.lockedAt} >= 0`),
    check("assignments_graded_at_check", sql`${table.gradedAt} is null or ${table.gradedAt} >= 0`),
    check(
      "assignments_time_order_check",
      sql`${table.gradedAt} is null or ${table.lockedAt} is null or ${table.gradedAt} >= ${table.lockedAt}`,
    ),
  ],
);

export const grades = sqliteTable(
  "grades",
  {
    id: text("id").primaryKey(),
    responseId: text("responseId")
      .notNull()
      .references(() => responses.id, { onDelete: "cascade", onUpdate: "cascade" }),
    graderId: text("graderId")
      .notNull()
      .references(() => graders.id, { onDelete: "restrict", onUpdate: "cascade" }),
    score: real("score").notNull(),
    pass: integer("pass").notNull(),
  },
  (table) => [
    uniqueIndex("grades_response_pass_unique").on(table.responseId, table.pass),
    uniqueIndex("grades_response_grader_unique").on(table.responseId, table.graderId),
    index("grades_grader_id_idx").on(table.graderId),
    check("grades_score_check", sql`${table.score} >= 0`),
    check("grades_pass_check", sql`${table.pass} in (1, 2, 3)`),
  ],
);

export const audit = sqliteTable(
  "audit",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    ts: integer("ts").notNull(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    entityType: text("entityType").notNull(),
    entityId: text("entityId").notNull(),
    payloadHash: text("payloadHash").notNull(),
    prevHash: text("prevHash").notNull(),
    thisHash: text("thisHash").notNull(),
  },
  (table) => [
    uniqueIndex("audit_this_hash_unique").on(table.thisHash),
    index("audit_entity_idx").on(table.entityType, table.entityId, table.seq),
    index("audit_ts_idx").on(table.ts),
    check("audit_ts_check", sql`${table.ts} >= 0`),
    check("audit_payload_hash_check", sql`length(${table.payloadHash}) = 64`),
    check("audit_prev_hash_check", sql`length(${table.prevHash}) = 64`),
    check("audit_this_hash_check", sql`length(${table.thisHash}) = 64`),
  ],
);

export const incidents = sqliteTable(
  "incidents",
  {
    id: text("id").primaryKey(),
    ts: integer("ts").notNull(),
    type: text("type").$type<IncidentType>().notNull(),
    message: text("message").notNull(),
    severity: text("severity").$type<IncidentSeverity>().notNull(),
    resolved: integer("resolved", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    index("incidents_resolved_severity_ts_idx").on(table.resolved, table.severity, table.ts),
    check("incidents_ts_check", sql`${table.ts} >= 0`),
    check(
      "incidents_type_check",
      sql`${table.type} in ('pipeline', 'security', 'integrity', 'deadline', 'delivery')`,
    ),
    check("incidents_severity_check", sql`${table.severity} in ('info', 'warning', 'critical')`),
    check("incidents_resolved_check", sql`${table.resolved} in (0, 1)`),
  ],
);

export type School = typeof schools.$inferSelect;
export type Student = typeof students.$inferSelect;
export type Exam = typeof exams.$inferSelect;
export type Item = typeof items.$inferSelect;
export type Paper = typeof papers.$inferSelect;
export type StudentResponse = typeof responses.$inferSelect;
export type Grader = typeof graders.$inferSelect;
export type Assignment = typeof assignments.$inferSelect;
export type Grade = typeof grades.$inferSelect;
export type AuditEntry = typeof audit.$inferSelect;
export type Incident = typeof incidents.$inferSelect;
