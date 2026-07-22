import { z } from "zod";

import {
  auditVerifyResponseSchema,
  gradeClaimRequestSchema,
  gradeClaimResponseSchema,
  gradeResolveRequestSchema,
  gradeResolveResponseSchema,
  gradeSubmitRequestSchema,
  gradeSubmitResponseSchema,
  gradingContextResponseSchema,
  ingestRequestSchema,
  ingestResponseSchema,
  liveDashboardResponseSchema,
  opsDashboardResponseSchema,
  metricsRequestSchema,
  metricsResponseSchema,
  progressRequestSchema,
  progressResponseSchema,
  progressWebSocketResponseSchema,
  publishRequestSchema,
  publishResponseSchema,
  resultsRequestSchema,
  resultsResponseSchema,
} from "./schemas.js";
import type { ProgressSnapshot } from "./types.js";

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
}

export function createApiClient(options: ApiClientOptions = {}) {
  const baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
  const fetcher = options.fetch ?? globalThis.fetch;

  async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const response = await fetcher(`${baseUrl}${path}`, init);

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      let message = detail;
      try {
        const parsed = JSON.parse(detail) as { error?: unknown };
        if (typeof parsed.error === "string") message = parsed.error;
      } catch {
        // Preserve non-JSON response text from proxies and upstream services.
      }
      throw new Error(message || `API request failed (${response.status})`);
    }

    return schema.parse(await response.json());
  }

  function post<TInput, TOutput>(
    path: string,
    requestSchema: z.ZodType<TInput>,
    responseSchema: z.ZodType<TOutput>,
    input: TInput,
    signal?: AbortSignal,
  ): Promise<TOutput> {
    const body = requestSchema.parse(input);

    return request(path, responseSchema, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  }

  return {
    ingest(scan: File, examId: string, studentId: string, signal?: AbortSignal) {
      const input = ingestRequestSchema.parse({ scan, examId, studentId });
      const body = new FormData();
      body.set("scan", input.scan);
      body.set("examId", input.examId);
      body.set("studentId", input.studentId);

      return request("/api/ingest", ingestResponseSchema, { method: "POST", body, signal });
    },

    claim(input: z.input<typeof gradeClaimRequestSchema>, signal?: AbortSignal) {
      return post(
        "/api/grade/claim",
        gradeClaimRequestSchema,
        gradeClaimResponseSchema,
        input,
        signal,
      );
    },

    submit(input: z.input<typeof gradeSubmitRequestSchema>, signal?: AbortSignal) {
      return post(
        "/api/grade/submit",
        gradeSubmitRequestSchema,
        gradeSubmitResponseSchema,
        input,
        signal,
      );
    },

    gradingContext(signal?: AbortSignal) {
      return request("/api/grade/context", gradingContextResponseSchema, { signal });
    },

    resolve(input: z.input<typeof gradeResolveRequestSchema>, signal?: AbortSignal) {
      return post(
        "/api/grade/resolve",
        gradeResolveRequestSchema,
        gradeResolveResponseSchema,
        input,
        signal,
      );
    },

    progress(examId: string, signal?: AbortSignal) {
      const query = progressRequestSchema.parse({ examId });
      const params = new URLSearchParams(query);
      return request(`/api/progress?${params}`, progressResponseSchema, { signal });
    },

    liveDashboard(signal?: AbortSignal) {
      return request("/api/live", liveDashboardResponseSchema, { signal });
    },

    opsDashboard(signal?: AbortSignal) {
      return request("/api/ops", opsDashboardResponseSchema, { signal });
    },

    metrics(examId: string, signal?: AbortSignal) {
      const query = metricsRequestSchema.parse({ examId });
      const params = new URLSearchParams(query);
      return request(`/api/metrics?${params}`, metricsResponseSchema, { signal });
    },

    connectProgress(examId: string, onSnapshot: (snapshot: ProgressSnapshot) => void) {
      const query = progressRequestSchema.parse({ examId });
      const origin = baseUrl || globalThis.location?.origin;

      if (!origin) {
        throw new Error("A baseUrl is required outside a browser");
      }

      const url = new URL("/api/ws", origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.search = new URLSearchParams(query).toString();

      const socket = new WebSocket(url);
      socket.addEventListener("message", (event) => {
        try {
          const payload = progressWebSocketResponseSchema.parse(JSON.parse(String(event.data)));
          onSnapshot(payload);
        } catch {
          socket.close(1003, "Invalid progress payload");
        }
      });

      return socket;
    },

    publish(input: z.input<typeof publishRequestSchema>, signal?: AbortSignal) {
      return post("/api/publish", publishRequestSchema, publishResponseSchema, input, signal);
    },

    results(input: z.input<typeof resultsRequestSchema>, signal?: AbortSignal) {
      const query = resultsRequestSchema.parse(input);
      const params = new URLSearchParams(query);
      return request(`/api/results?${params}`, resultsResponseSchema, { signal });
    },

    verifyAudit(signal?: AbortSignal) {
      return request("/api/audit/verify", auditVerifyResponseSchema, { signal });
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
