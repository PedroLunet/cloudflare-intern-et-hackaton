import { describe, expect, it, vi } from "vitest";
import type { Env, IngestQueueMessage, NotifyQueueMessage } from "../src/env";
import { handleQueue } from "../src/queues";

function queueMessage<T>(body: T, id: string) {
  return {
    id,
    timestamp: new Date(),
    body,
    attempts: 1,
    ack: vi.fn(),
    retry: vi.fn(),
  };
}

function batch<T>(...messages: ReturnType<typeof queueMessage<T>>[]): MessageBatch<T> {
  return {
    queue: "test",
    messages,
    ackAll: vi.fn(),
    retryAll: vi.fn(),
  } as unknown as MessageBatch<T>;
}

describe("queue orchestration", () => {
  it("starts each ingestion workflow once across queue redelivery", async () => {
    let created = false;
    const create = vi.fn(async () => {
      created = true;
      return { id: "ingest-paper-1", status: async () => ({}) };
    });
    const env = {
      INGESTION: {
        get: async () => ({
          id: "ingest-paper-1",
          status: async () => {
            if (!created) throw new Error("not found");
            return {};
          },
        }),
        create,
      },
    } as unknown as Env;
    const body: IngestQueueMessage = {
      type: "ingest",
      paperId: "paper-1",
      examId: "exam-1",
      scanKey: "scans/exam-1/paper-1.webp",
    };
    const first = queueMessage(body, "message-1");
    const second = queueMessage(body, "message-2");

    await handleQueue(batch(first), env);
    await handleQueue(batch(second), env);

    expect(create).toHaveBeenCalledTimes(1);
    expect(first.ack).toHaveBeenCalledOnce();
    expect(second.ack).toHaveBeenCalledOnce();
  });

  it("deduplicates successful guardian notifications", async () => {
    const cache = new Map<string, string>();
    const send = vi.fn(async () => undefined);
    const env = {
      CACHE: {
        get: async (key: string) => cache.get(key) ?? null,
        put: async (key: string, value: string) => {
          cache.set(key, value);
        },
      },
      SEND_EMAIL: { send },
    } as unknown as Env;
    const body: NotifyQueueMessage = {
      type: "notify",
      notificationId: "exam-1:student-1:revision-1",
      examId: "exam-1",
      studentId: "student-1",
      guardianEmail: "guardian@example.test",
    };

    await handleQueue(batch(queueMessage(body, "message-1")), env);
    await handleQueue(batch(queueMessage(body, "message-2")), env);

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("retries notification delivery when email is unavailable", async () => {
    const body: NotifyQueueMessage = {
      type: "notify",
      notificationId: "exam-1:student-1:revision-1",
      examId: "exam-1",
      studentId: "student-1",
      guardianEmail: "guardian@example.test",
    };
    const message = queueMessage(body, "message-1");

    await handleQueue(batch(message), {} as Env);

    expect(message.retry).toHaveBeenCalledWith({ delaySeconds: 2 });
    expect(message.ack).not.toHaveBeenCalled();
  });
});
