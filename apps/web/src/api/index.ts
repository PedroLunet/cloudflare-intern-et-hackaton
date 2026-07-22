import { createApiClient, type GradingContextResponse, type LiveDashboardResponse, type OpsDashboardResponse, type ProgressSnapshot, type StudentResponse } from "@exam/shared";
import { auditMock, claimMock, itemReference, liveDashboardMock, opsDashboardMock, progressMock, resultsMock, submitMock } from "./mock";
import type { AuditVerification, ResultsPayload } from "./types";

export type { AuditVerification, ResultsPayload } from "./types";
export { itemReference };

export const isMockMode = import.meta.env.VITE_MOCK === "true";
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

export async function getGradingContext(): Promise<GradingContextResponse> {
  if (isMockMode) {
    return {
      queues: [{
        exam: { id: itemReference.examId, subject: "Mathematics A", code: "635", phase: "first", examDate: "2026-06-25" },
        item: itemReference,
        pending: 286,
      }],
    };
  }
  return realClient.gradingContext();
}

export function getScanUrl(key: string): string {
  return `${API_BASE}/api/scan?${new URLSearchParams({ key })}`;
}

export async function getProgress(examId: string): Promise<ProgressSnapshot> {
  if (isMockMode) return progressMock();
  return realClient.progress(examId);
}

export async function verifyAudit(): Promise<AuditVerification> {
  if (isMockMode) return auditMock();
  return realClient.verifyAudit();
}

export async function getLiveDashboard(): Promise<LiveDashboardResponse> {
  if (isMockMode) return liveDashboardMock();
  return realClient.liveDashboard();
}

export async function getOpsDashboard(): Promise<OpsDashboardResponse> {
  if (isMockMode) return opsDashboardMock();
  return realClient.opsDashboard();
}

export async function lookupResults(examNumber: string, token: string): Promise<ResultsPayload> {
  if (isMockMode) return resultsMock(examNumber);
  return realClient.results({ examNumber, token });
}

export function subscribeToProgress(
  examId: string,
  onSnapshot: (snapshot: ProgressSnapshot) => void,
  onConnectionChange?: (mode: "stream" | "poll") => void,
  onError?: (error: Error) => void,
): () => void {
  let stopped = false;
  let pollTimer: number | undefined;
  let socket: WebSocket | undefined;

  const emitPoll = async () => {
    try {
      const snapshot = await getProgress(examId);
      if (!stopped) onSnapshot(snapshot);
    } catch (error) {
      if (!stopped) onError?.(error instanceof Error ? error : new Error("Unable to load progress."));
    }
  };

  if (isMockMode) {
    onConnectionChange?.("stream");
    void emitPoll();
    pollTimer = window.setInterval(() => void emitPoll(), 1000);
  } else {
    const startPolling = () => {
      if (stopped || pollTimer !== undefined) return;
      onConnectionChange?.("poll");
      void emitPoll();
      pollTimer = window.setInterval(() => void emitPoll(), 1000);
    };

    void getProgress(examId)
      .then((snapshot) => {
        if (stopped) return;
        onSnapshot(snapshot);
        try {
          socket = realClient.connectProgress(examId, onSnapshot);
          socket.onopen = () => {
            if (pollTimer !== undefined) window.clearInterval(pollTimer);
            pollTimer = undefined;
            onConnectionChange?.("stream");
          };
          socket.onerror = startPolling;
          socket.onclose = startPolling;
        } catch {
          startPolling();
        }
      })
      .catch((error) => {
        onError?.(error instanceof Error ? error : new Error("Unable to load progress."));
        startPolling();
      });
  }

  return () => {
    stopped = true;
    socket?.close();
    if (pollTimer !== undefined) window.clearInterval(pollTimer);
  };
}
