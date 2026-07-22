import type { Env, NotifyQueueMessage } from "../../env";

export async function notifyGuardian(
  env: Env,
  message: NotifyQueueMessage,
): Promise<{ sent: boolean }> {
  if (!env.SEND_EMAIL || !message.guardianEmail) return { sent: false };
  await env.SEND_EMAIL.send({
    from: "results@exam-platform.invalid",
    to: message.guardianEmail,
    subject: "Your exam results are available",
    text: `Results for exam ${message.examId} are now available in the secure portal.`,
  });
  return { sent: true };
}

export async function enqueueGuardianNotification(
  env: Env,
  message: NotifyQueueMessage,
): Promise<{ queued: boolean }> {
  if (!env.NOTIFY_QUEUE) return { queued: false };
  await env.NOTIFY_QUEUE.send(message);
  return { queued: true };
}
