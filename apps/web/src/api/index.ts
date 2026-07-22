import { createApiClient, type ProgressSnapshot, type StudentResponse } from "@exam/shared";
import { auditMock, claimMock, itemReference, progressMock, resultsMock, submitMock } from "./mock";
import type { AuditVerification, ResultsPayload } from "./types";

export type { AuditVerification, ResultsPayload } from "./types";
export { itemReference };

export const isMockMode = import.meta.env.VITE_MOCK !== "false";
const API_BASE = (import.meta.env.VITE_API_BASE ?? "").replace(/\/$/, "");
const realClient = createApiClient({ baseUrl: API_BASE });

export async function claimResponse(examId: string, itemId: string, graderId: string): Promise<{ response: StudentResponse | null }> {
  if (isMockMode) return claimMock(itemId, graderId);
  return realClient.claim({ examId, itemId, graderId });
}

export async function submitGrade(responseId: string, graderId: string, score: number): Promise<{ ok: boolean; next?: StudentResponse }> {
  if (isMockMode) return submitMock(responseId, graderId, score);
  return realClient.submit({ responseId, graderId, score });
}

export async function getProgress(examId: string): Promise<ProgressSnapshot> {
  if (isMockMode) return progressMock();
  return realClient.progress(examId);
}

export async function verifyAudit(): Promise<AuditVerification> {
  if (isMockMode) return auditMock();
  return realClient.verifyAudit();
}

export async function lookupResults(examNumber: string, token: string): Promise<ResultsPayload> {
  if (isMockMode) return resultsMock(examNumber);
  const payload = await realClient.results({ examNumber, token });
  return {
    student: {
      name: String(payload.student.name ?? ""),
      examNumber: String(payload.student.examNumber ?? examNumber),
      school: String(payload.student.school ?? ""),
    },
    grades: payload.grades.map((grade) => ({
      subject: String(grade.subject ?? ""),
      code: String(grade.code ?? ""),
      grade: Number(grade.grade ?? 0),
      max: Number(grade.max ?? 20),
      status: String(grade.status ?? "Published"),
    })),
    pdfUrl: payload.pdfUrl,
  };
}

export function subscribeToProgress(
  examId: string,
  onSnapshot: (snapshot: ProgressSnapshot) => void,
  onConnectionChange?: (mode: "stream" | "poll") => void,
): () => void {
  let stopped = false;
  let pollTimer: number | undefined;
  let socket: WebSocket | undefined;

  const emitPoll = () => {
    void getProgress(examId).then((snapshot) => {
      if (!stopped) onSnapshot(snapshot);
    });
  };

  if (isMockMode) {
    onConnectionChange?.("stream");
    emitPoll();
    pollTimer = window.setInterval(emitPoll, 1000);
  } else {
    const startPolling = () => {
      if (stopped || pollTimer !== undefined) return;
      onConnectionChange?.("poll");
      emitPoll();
      pollTimer = window.setInterval(emitPoll, 1000);
    };

    try {
      socket = realClient.connectProgress(examId, onSnapshot);
      socket.onopen = () => onConnectionChange?.("stream");
      socket.onerror = startPolling;
      socket.onclose = startPolling;
    } catch {
      startPolling();
    }
  }

  return () => {
    stopped = true;
    socket?.close();
    if (pollTimer !== undefined) window.clearInterval(pollTimer);
  };
}
