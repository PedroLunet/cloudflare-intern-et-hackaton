import type { Env, IngestQueueMessage, NotifyQueueMessage } from "../env";
import { logEvent } from "../observability";
import { notifyGuardian } from "../services/delivery";

type QueueMessage = IngestQueueMessage | NotifyQueueMessage;

function messageType(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return typeof (value as { type?: unknown }).type === "string"
    ? (value as { type: string }).type
    : null;
}

function isIngestMessage(value: unknown): value is IngestQueueMessage {
  if (messageType(value) !== "ingest") return false;
  const body = value as Record<string, unknown>;
  return [body.paperId, body.examId, body.scanKey].every((field) => typeof field === "string" && field.length > 0);
}

function isNotifyMessage(value: unknown): value is NotifyQueueMessage {
  if (messageType(value) !== "notify") return false;
  const body = value as Record<string, unknown>;
  return [body.notificationId, body.examId, body.guardianEmail].every(
    (field) => typeof field === "string" && field.length > 0,
  );
}

async function startIngestion(env: Env, message: IngestQueueMessage): Promise<void> {
  if (!env.INGESTION) throw new Error("INGESTION binding is not provisioned");
  const workflowId = `ingest-${message.paperId}`;
  try {
    const existing = await env.INGESTION.get(workflowId);
    await existing.status();
    return;
  } catch {
    // A missing instance is expected for the first delivery.
  }
  const { type: _type, ...params } = message;
  await env.INGESTION.create({ id: workflowId, params });
}

async function deliverNotification(env: Env, message: NotifyQueueMessage): Promise<void> {
  const dedupeKey = `notification:${message.notificationId}`;
  if (await env.CACHE?.get(dedupeKey)) return;
  const result = await notifyGuardian(env, message);
  if (!result.sent) throw new Error("guardian email delivery is unavailable");
  await env.CACHE?.put(dedupeKey, String(Date.now()), { expirationTtl: 60 * 60 * 24 * 30 });
}

export async function handleQueue(batch: MessageBatch<QueueMessage>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      if (isIngestMessage(message.body)) {
        await startIngestion(env, message.body);
      } else if (isNotifyMessage(message.body)) {
        await deliverNotification(env, message.body);
      } else {
        logEvent("queue.invalid_message", { queue: batch.queue, messageId: message.id });
        message.ack();
        continue;
      }
      message.ack();
    } catch (error) {
      logEvent("queue.retry", {
        queue: batch.queue,
        messageId: message.id,
        attempt: message.attempts,
        error: error instanceof Error ? error.message : String(error),
      });
      message.retry({ delaySeconds: Math.min(300, 2 ** Math.min(message.attempts, 8)) });
    }
  }
}
