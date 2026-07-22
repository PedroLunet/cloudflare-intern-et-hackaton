export type Role = "teacher" | "senior" | "ministry";
export type PaperStatus = "uploaded" | "processing" | "ready" | "error";
export type ResponseStatus = "pending" | "locked" | "graded" | "double" | "conflict" | "final";

export interface Exam { id: string; subject: string; code: string; phase: string; examDate: string; }
export interface Item {
  id: string; examId: string; number: number; maxScore: number; rubric: string;
  anchors: { answer: string; score: number }[];   // reference answers shown to the teacher
}
export interface StudentResponse {
  id: string; paperId: string; examId: string; itemId: string;
  studentAlias: string; region: string;
  cropKey?: string;      // R2 key of the scanned crop the teacher grades
  ocrText: string;       // OCR transcript (assist only — teacher grades from the scan)
  status: ResponseStatus;
}
export interface Assignment {
  id: string; responseId: string; graderId: string;
  state: ResponseStatus; score?: number; lockedAt?: number; gradedAt?: number;
}
export interface ProgressSnapshot {
  examId: string; total: number; graded: number; conflicts: number;
  perItem: Record<string, { total: number; graded: number }>; updatedAt: number;
}
export interface AuditEntry {
  seq: number; ts: number; actor: string; action: string;
  entityType: string; entityId: string; thisHash: string; prevHash: string;
}
