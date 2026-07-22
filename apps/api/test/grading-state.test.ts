import { describe, expect, it } from "vitest";
import {
  claimNextResponse,
  emptyPoolState,
  enqueueResponses,
  submitResponseGrade,
} from "../src/do/grading-state";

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
