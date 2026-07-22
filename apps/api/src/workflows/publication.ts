export interface ResponseScores {
  responseId: string;
  paperId: string;
  itemId: string;
  status: string;
  maxScore: number;
  pass1: number | null;
  pass2: number | null;
  pass3: number | null;
}

export interface PublicationExam {
  id: string;
  subject: string;
  code: string;
}

export interface PublicationPaper {
  id: string;
  status: string;
  studentId: string;
  name: string;
  alias: string;
  examNumber: string;
  school: string;
  guardianEmail: string;
}

export interface PublishedGrade {
  examId: string;
  subject: string;
  code: string;
  grade: number;
  max: number;
  status: "Published";
}

export interface PublicationResult {
  student: {
    id: string;
    name: string;
    alias: string;
    examNumber: string;
    school: string;
  };
  grades: PublishedGrade[];
  pdfUrl: string;
}

export interface PublicationRecord {
  paper: PublicationPaper;
  result: PublicationResult;
}

export function reconciledStatus(
  scores: Pick<ResponseScores, "status" | "pass1" | "pass2" | "pass3">,
  conflictThreshold: number,
): string {
  if (scores.pass3 !== null) return "final";
  if (scores.pass1 === null || scores.pass2 === null) return scores.status;
  return Math.abs(scores.pass1 - scores.pass2) > conflictThreshold ? "conflict" : "final";
}

export function finalScore(scores: Pick<ResponseScores, "pass1" | "pass2" | "pass3">): number | null {
  if (scores.pass3 !== null) return scores.pass3;
  if (scores.pass1 === null || scores.pass2 === null) return null;
  return (scores.pass1 + scores.pass2) / 2;
}

function rounded(value: number): number {
  return Math.round(value * 100) / 100;
}

function isPublishedGrade(value: unknown): value is PublishedGrade {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const grade = value as Record<string, unknown>;
  return (
    typeof grade.examId === "string" &&
    typeof grade.subject === "string" &&
    typeof grade.code === "string" &&
    typeof grade.grade === "number" &&
    Number.isFinite(grade.grade) &&
    grade.grade >= 0 &&
    typeof grade.max === "number" &&
    Number.isFinite(grade.max) &&
    grade.max > 0 &&
    grade.grade <= grade.max &&
    grade.status === "Published"
  );
}

export function mergePublishedResult(existing: unknown, current: PublicationResult): PublicationResult {
  if (!existing || typeof existing !== "object" || Array.isArray(existing)) return current;
  const cachedGrades = (existing as { grades?: unknown }).grades;
  if (!Array.isArray(cachedGrades)) return current;
  const examId = current.grades[0]?.examId;
  return {
    ...current,
    grades: [
      ...cachedGrades.filter(isPublishedGrade).filter((grade) => grade.examId !== examId),
      ...current.grades,
    ],
  };
}

export function correctedPdfKey(examId: string, paperId: string): string {
  return `results/${encodeURIComponent(examId)}/${encodeURIComponent(paperId)}.pdf`;
}

export function buildPublicationRecords(
  exam: PublicationExam,
  examItemIds: string[],
  papers: PublicationPaper[],
  responses: ResponseScores[],
): { records: PublicationRecord[]; unresolvedResponseIds: string[] } {
  if (examItemIds.length === 0) throw new Error(`exam has no publishable items: ${exam.id}`);
  const unresolvedResponseIds: string[] = [];
  const records: PublicationRecord[] = [];
  const expectedItems = new Set(examItemIds);
  const responsesByPaper = new Map<string, ResponseScores[]>();
  for (const response of responses) {
    const paperResponses = responsesByPaper.get(response.paperId) ?? [];
    paperResponses.push(response);
    responsesByPaper.set(response.paperId, paperResponses);
  }

  for (const paper of papers) {
    if (paper.status !== "ready") {
      unresolvedResponseIds.push(`paper:${paper.id}:status:${paper.status}`);
      continue;
    }
    const paperResponses = responsesByPaper.get(paper.id) ?? [];
    const presentItems = new Set(paperResponses.map((response) => response.itemId));
    const missingItems = examItemIds.filter((itemId) => !presentItems.has(itemId));
    const unexpectedItems = [...presentItems].filter((itemId) => !expectedItems.has(itemId));
    const hasDuplicates = presentItems.size !== paperResponses.length;
    if (missingItems.length > 0 || unexpectedItems.length > 0 || hasDuplicates) {
      unresolvedResponseIds.push(
        ...missingItems.map((itemId) => `paper:${paper.id}:missing:${itemId}`),
        ...unexpectedItems.map((itemId) => `paper:${paper.id}:unexpected:${itemId}`),
        ...(hasDuplicates ? [`paper:${paper.id}:duplicate-item-response`] : []),
      );
      continue;
    }

    let grade = 0;
    let max = 0;
    let unresolved = false;
    for (const response of paperResponses) {
      const score = finalScore(response);
      if (response.status !== "final" || score === null) {
        unresolvedResponseIds.push(response.responseId);
        unresolved = true;
        continue;
      }
      if (score < 0 || score > response.maxScore) {
        throw new Error(`final score is outside item bounds: ${response.responseId}`);
      }
      grade += score;
      max += response.maxScore;
    }
    if (unresolved) continue;

    records.push({
      paper,
      result: {
        student: {
          id: paper.studentId,
          name: paper.name,
          alias: paper.alias,
          examNumber: paper.examNumber,
          school: paper.school,
        },
        grades: [{
          examId: exam.id,
          subject: exam.subject,
          code: exam.code,
          grade: rounded(grade),
          max: rounded(max),
          status: "Published",
        }],
        pdfUrl: `/${correctedPdfKey(exam.id, paper.id)}`,
      },
    });
  }

  return { records, unresolvedResponseIds };
}
