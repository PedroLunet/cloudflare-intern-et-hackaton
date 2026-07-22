import type { Env, IngestQueueMessage, NotifyQueueMessage } from "../env";
import { notifyGuardian } from "../services/delivery";

type QueueMessage = IngestQueueMessage | NotifyQueueMessage;

export async function handleQueue(batch: MessageBatch<QueueMessage>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      if (message.body.type === "ingest") {
        if (env.INGESTION) {
          const { type: _type, ...params } = message.body;
          await env.INGESTION.create({ id: `ingest-${params.paperId}`, params });
        }
      } else {
        await notifyGuardian(env, message.body);
      }
      message.ack();
    } catch {
      message.retry();
    }
  }
}
