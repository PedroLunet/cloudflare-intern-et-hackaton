import { describe, expect, it } from "vitest";
import {
  claimNextResponse,
  emptyPoolState,
  enqueueResponses,
  resolveConflict,
  submitResponseGrade,
  type PoolState,
} from "../src/do/grading-state";

function conflictedPool(): { state: PoolState; responseId: string } {
  const queued = enqueueResponses(emptyPoolState(), ["r1"]);
  const firstClaim = claimNextResponse(queued.state, "grader-a", 1);
  const firstMark = submitResponseGrade(firstClaim.state, {
    graderId: "grader-a",
    responseId: "r1",
    score: 4,
    threshold: 2,
    now: 2,
  });
  const secondClaim = claimNextResponse(firstMark.state, "grader-b", 3);
  const secondMark = submitResponseGrade(secondClaim.state, {
    graderId: "grader-b",
    responseId: "r1",
    score: 18,
    threshold: 2,
    now: 4,
  });
  expect(secondMark.result.status).toBe("conflict");
  return { state: secondMark.state, responseId: "r1" };
}

describe("grading pool state", () => {
  it("enqueues IDs once and never assigns one response to two active graders", () => {
    const queued = enqueueResponses(emptyPoolState(), ["r1", "r1", "r2"]);
    const first = claimNextResponse(queued.state, "grader-a", 1);
    const second = claimNextResponse(first.state, "grader-b", 2);

    expect(queued.added).toBe(2);
    expect(first.claim?.responseId).toBe("r1");
    expect(second.claim?.responseId).toBe("r2");
    expect(first.claim?.responseId).not.toBe(second.claim?.responseId);
  });

  it("locks out a second grader when only one response is available", () => {
    const queued = enqueueResponses(emptyPoolState(), ["r1"]);
    const first = claimNextResponse(queued.state, "grader-a", 1);
    const second = claimNextResponse(first.state, "grader-b", 2);

    expect(first.claim?.responseId).toBe("r1");
    expect(second.claim).toBeNull();
  });

  it("allows only a different grader to perform the blind second mark", () => {
    const queued = enqueueResponses(emptyPoolState(), ["r1"]);
    const firstClaim = claimNextResponse(queued.state, "grader-a", 1);
    const firstMark = submitResponseGrade(firstClaim.state, {
      graderId: "grader-a",
      responseId: "r1",
      score: 12,
      maxScore: 20,
      threshold: 2,
      now: 2,
    });
    const sameGrader = claimNextResponse(firstMark.state, "grader-a", 3);
    const secondGrader = claimNextResponse(sameGrader.state, "grader-b", 4);

    expect(firstMark.result.status).toBe("double");
    expect(sameGrader.claim).toBeNull();
    expect(secondGrader.claim).toMatchObject({ responseId: "r1", pass: 2 });
  });

  it("flags only differences above the configured conflict threshold", () => {
    const queued = enqueueResponses(emptyPoolState(), ["r1"]);
    const firstClaim = claimNextResponse(queued.state, "grader-a", 1);
    const firstMark = submitResponseGrade(firstClaim.state, {
      graderId: "grader-a",
      responseId: "r1",
      score: 10,
      threshold: 2,
      now: 2,
    });
    const secondClaim = claimNextResponse(firstMark.state, "grader-b", 3);
    const secondMark = submitResponseGrade(secondClaim.state, {
      graderId: "grader-b",
      responseId: "r1",
      score: 13,
      threshold: 2,
      now: 4,
    });

    expect(secondMark.result.status).toBe("conflict");
  });

  it("lets a senior resolve a conflict with an authoritative third mark (pass 3 -> final)", () => {
    const { state, responseId } = conflictedPool();
    const resolved = resolveConflict(state, {
      graderId: "grader-senior",
      responseId,
      score: 11,
      maxScore: 20,
      now: 5,
    });

    expect(resolved.result).toMatchObject({ pass: 3, status: "final", idempotent: false });
    expect(resolved.result.scores).toEqual([4, 18, 11]);
    expect(resolved.state.responses[responseId].phase).toBe("final");
  });

  it("refuses to resolve a response that is not in conflict", () => {
    const queued = enqueueResponses(emptyPoolState(), ["r1"]);
    const claimed = claimNextResponse(queued.state, "grader-a", 1);
    expect(() =>
      resolveConflict(claimed.state, { graderId: "grader-senior", responseId: "r1", score: 5, now: 2 }),
    ).toThrow("conflicted");
  });

  it("prevents a grader from resolving a response they already marked", () => {
    const { state, responseId } = conflictedPool();
    expect(() =>
      resolveConflict(state, { graderId: "grader-a", responseId, score: 6, now: 5 }),
    ).toThrow("already marked");
  });

  it("treats an identical senior resolution as idempotent", () => {
    const { state, responseId } = conflictedPool();
    const first = resolveConflict(state, {
      graderId: "grader-senior",
      responseId,
      score: 11,
      now: 5,
    });
    const replay = resolveConflict(first.state, {
      graderId: "grader-senior",
      responseId,
      score: 11,
      now: 6,
    });
    expect(replay.result.idempotent).toBe(true);
    expect(replay.result.scores).toEqual([4, 18, 11]);
  });

  it("rejects submissions from a non-owner and scores over the item maximum", () => {
    const queued = enqueueResponses(emptyPoolState(), ["r1"]);
    const claimed = claimNextResponse(queued.state, "grader-a", 1);

    expect(() =>
      submitResponseGrade(claimed.state, {
        graderId: "grader-b",
        responseId: "r1",
        score: 10,
        maxScore: 20,
        threshold: 2,
        now: 2,
      }),
    ).toThrow("does not own");
    expect(() =>
      submitResponseGrade(claimed.state, {
        graderId: "grader-a",
        responseId: "r1",
        score: 21,
        maxScore: 20,
        threshold: 2,
        now: 2,
      }),
    ).toThrow("cannot exceed");
  });
});
