import type { Item, LiveDashboardResponse, OpsDashboardResponse, ProgressSnapshot, StudentResponse } from "@exam/shared";
import type { AuditVerification, ResultsPayload } from "./types";

const itemData: Item = {
  id: "item-mat-3",
  examId: "exam-mat-a-2026",
  number: 3,
  maxScore: 10,
  rubric:
    "Establish a valid expression for the derivative, identify both stationary points, and justify the classification using sign variation or the second derivative.",
  anchors: [
    {
      answer: "Correct derivative and both points, with a complete maximum/minimum justification.",
      score: 10,
    },
    {
      answer: "Correct method and points, but classification is stated without sufficient justification.",
      score: 5,
    },
    {
      answer: "Some relevant differentiation work, with a material algebra or reasoning error.",
      score: 2,
    },
  ],
};

export const itemReference: Item = Object.freeze(itemData);

const BASE_RESPONSES: ReadonlyArray<StudentResponse> = Object.freeze([
  Object.freeze({
    id: "response-041882-07",
    paperId: "paper-041882",
    examId: itemReference.examId,
    itemId: itemReference.id,
    studentAlias: "Candidate 041 882",
    region: "Lisbon and Tagus Valley",
    cropKey: "2026/math-a/p1/041882/item-07.webp",
    ocrText:
      "f'(x) = 3x^2 - 12x + 9 = 3(x - 1)(x - 3). Therefore x = 1 and x = 3. The derivative changes from positive to negative at 1, so there is a local maximum. It changes from negative to positive at 3, so there is a local minimum.",
    status: "pending",
  }),
  Object.freeze({
    id: "response-074119-07",
    paperId: "paper-074119",
    examId: itemReference.examId,
    itemId: itemReference.id,
    studentAlias: "Candidate 074 119",
    region: "North",
    cropKey: "2026/math-a/p1/074119/item-07.webp",
    ocrText:
      "The derivative is 3(x - 1)(x - 3), giving critical points at 1 and 3. The table shows plus, minus, plus, hence maximum at x = 1 and minimum at x = 3.",
    status: "pending",
  }),
  Object.freeze({
    id: "response-016503-07",
    paperId: "paper-016503",
    examId: itemReference.examId,
    itemId: itemReference.id,
    studentAlias: "Candidate 016 503",
    region: "Centre",
    cropKey: "2026/math-a/p1/016503/item-07.webp",
    ocrText:
      "I differentiated the polynomial and found x = 1 and x = 3. At x = 1 the function turns down and at x = 3 it turns up.",
    status: "pending",
  }),
  Object.freeze({
    id: "response-093244-07",
    paperId: "paper-093244",
    examId: itemReference.examId,
    itemId: itemReference.id,
    studentAlias: "Candidate 093 244",
    region: "Alentejo",
    cropKey: "2026/math-a/p1/093244/item-07.webp",
    ocrText:
      "f'(x) = 3x^2 - 12x + 9. Solving gives x = 1 or x = 3. I used the second derivative to classify the points.",
    status: "pending",
  }),
]);

const responseState = BASE_RESPONSES.map((response) => ({ ...response }));
const claims = new Map<string, string>();
const mockStartedAt = Date.now();
let submittedInSession = 0;

const wait = (milliseconds = 360) => new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

function claimNow(itemId: string, graderId: string): StudentResponse | null {
  const response = responseState.find((candidate) => candidate.itemId === itemId && candidate.status === "pending");
  if (!response) return null;

  response.status = "locked";
  claims.set(response.id, graderId);
  return { ...response };
}

export async function claimMock(itemId: string, graderId: string) {
  await wait();
  return { response: claimNow(itemId, graderId) };
}

export async function submitMock(responseId: string, graderId: string, score: number) {
  await wait(420);
  const response = responseState.find((candidate) => candidate.id === responseId);
  if (!response || claims.get(responseId) !== graderId) {
    throw new Error("This response is not locked to the active grader.");
  }
  if (!Number.isInteger(score) || score < 0 || score > itemReference.maxScore) {
    throw new Error(`Score must be a whole number from 0 to ${itemReference.maxScore}.`);
  }

  response.status = "graded";
  claims.delete(responseId);
  submittedInSession += 1;
  const next = claimNow(response.itemId, graderId) ?? undefined;
  return { ok: true, next };
}

export function progressMock(): ProgressSnapshot {
  const elapsedSteps = Math.floor((Date.now() - mockStartedAt) / 1100);
  const total = 48_320;
  const graded = Math.min(total, 41_386 + elapsedSteps * 7 + submittedInSession);
  const split = [7_944, 7_122, 6_812, 6_404, 6_130, 5_980];
  const itemTotals = [8_160, 8_080, 8_020, 8_040, 7_980, 8_040];

  return {
    examId: itemReference.examId,
    total,
    graded,
    conflicts: 37 + Math.floor(elapsedSteps / 18),
    perItem: Object.fromEntries(
      split.map((base, index) => [
        `item-${index + 1}`,
        {
          total: itemTotals[index],
          graded: Math.min(itemTotals[index], base + elapsedSteps * (index + 2)),
        },
      ]),
    ),
    updatedAt: Date.now(),
  };
}

export async function auditMock(): Promise<AuditVerification> {
  await wait(180);
  return {
    head: "9f42b7e165a0281c54af8d7308d4a721b836c0f6d21ec61ae087bc32e6f491ad",
    valid: true,
    count: 128_441 + submittedInSession,
  };
}

export async function liveDashboardMock(): Promise<LiveDashboardResponse> {
  await wait(120);
  const snapshot = progressMock();
  const exams = [
    { id: "exam-mat-a-2026", name: "Mathematics A", detail: "Code 635", papers: 2_580, share: 0.34, offset: 1.8 },
    { id: "exam-portugues-2026", name: "Portuguese", detail: "Code 639", papers: 2_440, share: 0.33, offset: -2.5 },
    { id: "exam-fq-a-2026", name: "Physics and Chemistry A", detail: "Code 715", papers: 2_400, share: 0.33, offset: -5.3 },
  ];
  const regions = [
    { id: "north", name: "North", detail: "2,300 papers", papers: 2_300, share: 0.31, offset: -1.2 },
    { id: "centre", name: "Centre", detail: "1,640 papers", papers: 1_640, share: 0.22, offset: 2.4 },
    { id: "lisbon", name: "Lisbon and Tagus Valley", detail: "2,150 papers", papers: 2_150, share: 0.29, offset: -3.4 },
    { id: "south", name: "South and islands", detail: "1,330 papers", papers: 1_330, share: 0.18, offset: 4 },
  ];
  const completion = snapshot.total ? snapshot.graded / snapshot.total : 0;
  const rows = (entries: typeof exams | typeof regions) => entries.map((entry) => {
    const total = Math.round(snapshot.total * entry.share);
    return {
      id: entry.id,
      name: entry.name,
      detail: entry.detail,
      papers: entry.papers,
      total,
      graded: Math.min(total, Math.round(total * Math.max(0, completion + entry.offset / 100))),
      conflicts: Math.round(snapshot.conflicts * entry.share),
    };
  });

  return { paperCount: 7_420, examCount: exams.length, regionCount: regions.length, byExam: rows(exams), byRegion: rows(regions) };
}

export async function opsDashboardMock(): Promise<OpsDashboardResponse> {
  await wait(160);
  return {
    papers: { total: 7_462, uploaded: 24, processing: 118, ready: 7_320, error: 0 },
    grading: { total: 48_320, graded: 41_386, conflicts: 37 },
    schools: [
      { id: "school-1", name: "ES Camilo Castelo Branco", region: "North", papers: 412, ready: 412, totalResponses: 2_472, gradedResponses: 2_274 },
      { id: "school-2", name: "ES Quinta das Flores", region: "Centre", papers: 367, ready: 363, totalResponses: 2_202, gradedResponses: 1_916 },
      { id: "school-3", name: "ES do Restelo", region: "Lisbon", papers: 521, ready: 521, totalResponses: 3_126, gradedResponses: 2_626 },
      { id: "school-4", name: "ES Manuel Teixeira Gomes", region: "Algarve", papers: 289, ready: 277, totalResponses: 1_734, gradedResponses: 1_231 },
      { id: "school-5", name: "ES Antero de Quental", region: "Azores", papers: 198, ready: 194, totalResponses: 1_188, gradedResponses: 903 },
    ],
    incidents: [
      { id: "INC-1442", ts: Date.now() - 18 * 60_000, type: "pipeline", message: "Eight pages were requeued to an alternate processing region.", severity: "warning", resolved: false },
      { id: "INC-1438", ts: Date.now() - 29 * 60_000, type: "pipeline", message: "The North correction backlog returned below the five-minute target.", severity: "info", resolved: true },
      { id: "INC-1431", ts: Date.now() - 52 * 60_000, type: "integrity", message: "A duplicate response signal was routed to the examinations board.", severity: "info", resolved: true },
    ],
  };
}

export async function resultsMock(examNumber: string): Promise<ResultsPayload> {
  await wait(720);
  if (examNumber.replace(/\s/g, "") !== "2026000001") {
    throw new Error("No published record matches this examination number.");
  }

  return {
    student: {
      name: "Ines Duarte",
      examNumber: "2026000001",
      school: "Escola Secundaria do Restelo",
    },
    grades: [
      { subject: "Mathematics A", code: "635", grade: 17.8, max: 20, status: "Published", pdfUrl: "/corrected-exam-demo.pdf" },
      { subject: "Physics and Chemistry A", code: "715", grade: 16.4, max: 20, status: "Published", pdfUrl: "/corrected-exam-demo.pdf" },
      { subject: "Portuguese", code: "639", grade: 18.1, max: 20, status: "Published", pdfUrl: "/corrected-exam-demo.pdf" },
    ],
  };
}
