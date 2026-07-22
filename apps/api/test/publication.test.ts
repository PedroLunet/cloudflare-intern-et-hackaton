import { describe, expect, it } from "vitest";
import {
  buildPublicationRecords,
  finalScore,
  mergePublishedResult,
  reconciledStatus,
  type PublicationPaper,
  type ResponseScores,
} from "../src/workflows/publication";

const response: ResponseScores = {
  responseId: "response-1",
  paperId: "paper-1",
  itemId: "item-1",
  status: "final",
  maxScore: 10,
  pass1: 8,
  pass2: 9,
  pass3: null,
};

const paper: PublicationPaper = {
  id: "paper-1",
  status: "ready",
  studentId: "student-1",
  name: "Ana Silva",
  alias: "CAND-001",
  examNumber: "2026000001",
  school: "Escola Norte",
  guardianEmail: "guardian@example.test",
};

describe("publication finalization", () => {
  it("averages compatible blind marks", () => {
    expect(reconciledStatus(response, 2)).toBe("final");
    expect(finalScore(response)).toBe(8.5);
  });

  it("keeps discrepancies in conflict until a senior mark exists", () => {
    const conflict = { ...response, pass1: 10, pass2: 5 };
    expect(reconciledStatus(conflict, 2)).toBe("conflict");
    expect(reconciledStatus({ ...conflict, pass3: 7 }, 2)).toBe("final");
    expect(finalScore({ ...conflict, pass3: 7 })).toBe(7);
  });

  it("builds frontend-compatible result snapshots", () => {
    const result = buildPublicationRecords(
      { id: "exam-1", subject: "Matemática A", code: "635" },
      ["item-1", "item-2"],
      [paper],
      [response, { ...response, responseId: "response-2", itemId: "item-2", maxScore: 10, pass1: 7, pass2: 7 }],
    );

    expect(result.unresolvedResponseIds).toEqual([]);
    expect(result.records[0]?.result.grades[0]).toMatchObject({ grade: 15.5, max: 20, status: "Published" });
    expect(result.records[0]?.result.student.school).toBe("Escola Norte");
  });

  it("does not publish papers with unfinished responses", () => {
    const result = buildPublicationRecords(
      { id: "exam-1", subject: "Matemática A", code: "635" },
      ["item-1"],
      [paper],
      [{ ...response, status: "double", pass2: null }],
    );

    expect(result.records).toEqual([]);
    expect(result.unresolvedResponseIds).toEqual(["response-1"]);
  });

  it("rejects papers that are missing an exam item", () => {
    const result = buildPublicationRecords(
      { id: "exam-1", subject: "Matemática A", code: "635" },
      ["item-1", "item-2"],
      [paper],
      [response],
    );

    expect(result.records).toEqual([]);
    expect(result.unresolvedResponseIds).toEqual(["paper:paper-1:missing:item-2"]);
  });

  it("rejects papers that are not ready", () => {
    const result = buildPublicationRecords(
      { id: "exam-1", subject: "Matemática A", code: "635" },
      ["item-1"],
      [{ ...paper, status: "error" }],
      [response],
    );

    expect(result.records).toEqual([]);
    expect(result.unresolvedResponseIds).toEqual(["paper:paper-1:status:error"]);
  });

  it("drops raw pass-level cache rows while preserving published exams", () => {
    const current = buildPublicationRecords(
      { id: "exam-1", subject: "Matemática A", code: "635" },
      ["item-1"],
      [paper],
      [response],
    ).records[0]!.result;
    const merged = mergePublishedResult(
      {
        grades: [
          { subject: "raw", score: 8, pass: 1 },
          { examId: "exam-2", subject: "Português", code: "639", grade: 17, max: 20, status: "Published" },
        ],
      },
      current,
    );

    expect(merged.grades).toHaveLength(2);
    expect(merged.grades.map((grade) => grade.examId)).toEqual(["exam-2", "exam-1"]);
  });
});
