export type PoolPhase =
  | "first-pending"
  | "first-locked"
  | "second-pending"
  | "second-locked"
  | "final"
  | "conflict";

export interface MarkState {
  graderId: string;
  score: number;
  submittedAt: number;
}

export interface PoolResponseState {
  responseId: string;
  sequence: number;
  phase: PoolPhase;
  lockedBy?: string;
  lockedAt?: number;
  marks: MarkState[];
}

export interface GraderState {
  activeResponseId?: string;
  claimed: number;
  completed: number;
}

export interface PoolState {
  nextSequence: number;
  responses: Record<string, PoolResponseState>;
  graders: Record<string, GraderState>;
}

export interface ClaimResult {
  responseId: string;
  pass: 1 | 2;
  existing: boolean;
  graderLoad: GraderState;
}

export interface SubmitResult {
  responseId: string;
  pass: 1 | 2;
  status: "double" | "final" | "conflict";
  scores: number[];
  idempotent: boolean;
}

export interface ResolveResult {
  responseId: string;
  pass: 3;
  status: "final";
  scores: number[];
  idempotent: boolean;
}

export class PoolStateError extends Error {
  constructor(
    message: string,
    readonly code: "invalid" | "not-found" | "not-owner" | "active-lock",
  ) {
    super(message);
  }
}

export function emptyPoolState(): PoolState {
  return { nextSequence: 0, responses: {}, graders: {} };
}

function clonePoolState(state: PoolState): PoolState {
  return {
    nextSequence: state.nextSequence,
    responses: Object.fromEntries(
      Object.entries(state.responses).map(([id, response]) => [
        id,
        { ...response, marks: response.marks.map((mark) => ({ ...mark })) },
      ]),
    ),
    graders: Object.fromEntries(
      Object.entries(state.graders).map(([id, grader]) => [id, { ...grader }]),
    ),
  };
}

function cleanId(value: string, label: string): string {
  const id = value.trim();
  if (!id) {
    throw new PoolStateError(`${label} is required`, "invalid");
  }
  return id;
}

export function enqueueResponses(
  state: PoolState,
  responseIds: string[],
): { state: PoolState; added: number } {
  const next = clonePoolState(state);
  let added = 0;

  for (const value of responseIds) {
    const responseId = cleanId(value, "responseId");
    if (next.responses[responseId]) continue;

    next.responses[responseId] = {
      responseId,
      sequence: next.nextSequence++,
      phase: "first-pending",
      marks: [],
    };
    added++;
  }

  return { state: next, added };
}

export function claimNextResponse(
  state: PoolState,
  graderIdValue: string,
  now: number,
): { state: PoolState; claim: ClaimResult | null } {
  const graderId = cleanId(graderIdValue, "graderId");
  const next = clonePoolState(state);
  const grader = next.graders[graderId] ?? { claimed: 0, completed: 0 };
  next.graders[graderId] = grader;

  if (grader.activeResponseId) {
    const active = next.responses[grader.activeResponseId];
    if (active?.lockedBy === graderId) {
      return {
        state: next,
        claim: {
          responseId: active.responseId,
          pass: active.marks.length === 0 ? 1 : 2,
          existing: true,
          graderLoad: { ...grader },
        },
      };
    }
    delete grader.activeResponseId;
  }

  const candidate = Object.values(next.responses)
    .filter(
      (response) =>
        response.phase === "first-pending" ||
        (response.phase === "second-pending" &&
          !response.marks.some((mark) => mark.graderId === graderId)),
    )
    .sort((left, right) => {
      const leftPriority = left.phase === "second-pending" ? 0 : 1;
      const rightPriority = right.phase === "second-pending" ? 0 : 1;
      return leftPriority - rightPriority || left.sequence - right.sequence;
    })[0];

  if (!candidate) return { state: next, claim: null };

  candidate.phase = candidate.marks.length === 0 ? "first-locked" : "second-locked";
  candidate.lockedBy = graderId;
  candidate.lockedAt = now;
  grader.activeResponseId = candidate.responseId;
  grader.claimed++;

  return {
    state: next,
    claim: {
      responseId: candidate.responseId,
      pass: candidate.marks.length === 0 ? 1 : 2,
      existing: false,
      graderLoad: { ...grader },
    },
  };
}

export function releaseClaim(
  state: PoolState,
  graderIdValue: string,
  responseIdValue: string,
): PoolState {
  const graderId = cleanId(graderIdValue, "graderId");
  const responseId = cleanId(responseIdValue, "responseId");
  const next = clonePoolState(state);
  const response = next.responses[responseId];

  if (!response) throw new PoolStateError("response is not in this pool", "not-found");
  if (response.lockedBy !== graderId) {
    throw new PoolStateError("grader does not own this response", "not-owner");
  }

  response.phase = response.marks.length === 0 ? "first-pending" : "second-pending";
  delete response.lockedBy;
  delete response.lockedAt;
  if (next.graders[graderId]?.activeResponseId === responseId) {
    delete next.graders[graderId].activeResponseId;
  }
  return next;
}

export function submitResponseGrade(
  state: PoolState,
  input: {
    graderId: string;
    responseId: string;
    score: number;
    maxScore?: number;
    threshold: number;
    now: number;
  },
): { state: PoolState; result: SubmitResult } {
  const graderId = cleanId(input.graderId, "graderId");
  const responseId = cleanId(input.responseId, "responseId");
  if (!Number.isFinite(input.score) || input.score < 0) {
    throw new PoolStateError("score must be a non-negative finite number", "invalid");
  }
  if (input.maxScore !== undefined && input.score > input.maxScore) {
    throw new PoolStateError(`score cannot exceed ${input.maxScore}`, "invalid");
  }
  if (!Number.isFinite(input.threshold) || input.threshold < 0) {
    throw new PoolStateError("threshold must be a non-negative finite number", "invalid");
  }

  const next = clonePoolState(state);
  const response = next.responses[responseId];
  if (!response) throw new PoolStateError("response is not in this pool", "not-found");

  const priorMarkIndex = response.marks.findIndex((mark) => mark.graderId === graderId);
  if (priorMarkIndex !== -1) {
    const priorMark = response.marks[priorMarkIndex];
    if (priorMark.score !== input.score) {
      throw new PoolStateError("a submitted score cannot be changed", "not-owner");
    }
    return {
      state: next,
      result: {
        responseId,
        pass: (priorMarkIndex + 1) as 1 | 2,
        status:
          response.phase === "conflict"
            ? "conflict"
            : response.marks.length === 1
              ? "double"
              : "final",
        scores: response.marks.map((mark) => mark.score),
        idempotent: true,
      },
    };
  }

  if (response.lockedBy !== graderId) {
    throw new PoolStateError("grader does not own this response", "not-owner");
  }

  const pass = (response.marks.length + 1) as 1 | 2;
  if (pass !== 1 && pass !== 2) {
    throw new PoolStateError("response already has two marks", "invalid");
  }

  response.marks.push({ graderId, score: input.score, submittedAt: input.now });
  delete response.lockedBy;
  delete response.lockedAt;

  const grader = next.graders[graderId] ?? { claimed: 0, completed: 0 };
  next.graders[graderId] = grader;
  delete grader.activeResponseId;
  grader.completed++;

  let status: SubmitResult["status"];
  if (pass === 1) {
    response.phase = "second-pending";
    status = "double";
  } else if (Math.abs(response.marks[0].score - response.marks[1].score) > input.threshold) {
    response.phase = "conflict";
    status = "conflict";
  } else {
    response.phase = "final";
    status = "final";
  }

  return {
    state: next,
    result: {
      responseId,
      pass,
      status,
      scores: response.marks.map((mark) => mark.score),
      idempotent: false,
    },
  };
}

/**
 * Senior escalation: resolve a `conflict` response with an authoritative third mark.
 * Only responses currently in `conflict` can be resolved; the senior's mark becomes the
 * final score (pass 3) and the response leaves the pool as `final`.
 */
export function resolveConflict(
  state: PoolState,
  input: {
    graderId: string;
    responseId: string;
    score: number;
    maxScore?: number;
    now: number;
  },
): { state: PoolState; result: ResolveResult } {
  const graderId = cleanId(input.graderId, "graderId");
  const responseId = cleanId(input.responseId, "responseId");
  if (!Number.isFinite(input.score) || input.score < 0) {
    throw new PoolStateError("score must be a non-negative finite number", "invalid");
  }
  if (input.maxScore !== undefined && input.score > input.maxScore) {
    throw new PoolStateError(`score cannot exceed ${input.maxScore}`, "invalid");
  }

  const next = clonePoolState(state);
  const response = next.responses[responseId];
  if (!response) throw new PoolStateError("response is not in this pool", "not-found");

  const priorMarkIndex = response.marks.findIndex((mark) => mark.graderId === graderId);
  if (priorMarkIndex !== -1 && response.phase === "final") {
    // Idempotent replay of the same senior resolution.
    if (response.marks[priorMarkIndex].score !== input.score) {
      throw new PoolStateError("a submitted score cannot be changed", "not-owner");
    }
    return {
      state: next,
      result: {
        responseId,
        pass: 3,
        status: "final",
        scores: response.marks.map((mark) => mark.score),
        idempotent: true,
      },
    };
  }

  if (response.phase !== "conflict") {
    throw new PoolStateError("only a conflicted response can be resolved by a senior", "invalid");
  }
  if (priorMarkIndex !== -1) {
    throw new PoolStateError("a grader cannot resolve a response they already marked", "not-owner");
  }

  response.marks.push({ graderId, score: input.score, submittedAt: input.now });
  response.phase = "final";
  delete response.lockedBy;
  delete response.lockedAt;

  const grader = next.graders[graderId] ?? { claimed: 0, completed: 0 };
  next.graders[graderId] = grader;
  grader.completed++;

  return {
    state: next,
    result: {
      responseId,
      pass: 3,
      status: "final",
      scores: response.marks.map((mark) => mark.score),
      idempotent: false,
    },
  };
}
