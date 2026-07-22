import type { Env, NotifyQueueMessage } from "../../env";
import { logEvent } from "../../observability";

const DEFAULT_FROM = "results@exam-platform.gov.pt.invalid";

interface OptionalEmailConfig {
  EMAIL_FROM?: string;
  RESULTS_PORTAL_URL?: string;
}

export interface NotifyResult {
  sent: boolean;
  simulated: boolean;
  to?: string;
  error?: string;
}

function portalUrl(env: Env): string {
  const base = (env as unknown as OptionalEmailConfig).RESULTS_PORTAL_URL ?? "https://exam-platform.pages.dev/results";
  return base.replace(/\/$/, "");
}

function buildBody(env: Env, message: NotifyQueueMessage): { text: string; html: string; subject: string } {
  const link = portalUrl(env);
  const subject = "Your national exam results are available";
  const text = [
    "Hello,",
    "",
    "The corrected results for your national exam are now available in the secure portal.",
    `Look up your results here: ${link}`,
    "",
    "You will need your exam number to access the corrected exam PDF.",
    "This is an automated message from the national exam results platform.",
  ].join("\n");
  const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a">
    <div style="max-width:520px;margin:0 auto;padding:24px">
      <div style="border-bottom:3px solid #f6821f;padding-bottom:8px;margin-bottom:16px">
        <span style="text-transform:uppercase;letter-spacing:2px;font-size:11px;color:#f6821f;font-weight:700">National exam results</span>
        <h1 style="font-size:20px;margin:6px 0 0">Your results are available</h1>
      </div>
      <p>The corrected results for your national exam are now available in the secure portal.</p>
      <p><a href="${link}" style="display:inline-block;background:#f6821f;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">Open the results portal</a></p>
      <p style="color:#475569;font-size:13px">You will need your exam number to view and download your corrected exam PDF.</p>
      <p style="color:#94a3b8;font-size:11px">Automated message · secured by Cloudflare Turnstile.</p>
    </div></body></html>`;
  return { text, html, subject };
}

/**
 * Notify a student's guardian that results are ready. Uses the Email Workers
 * `send_email` binding when available. NEVER blocks the pipeline: on any failure
 * (binding missing, unverified recipient, transient error) it simulates a send and
 * logs a structured event so the demo keeps flowing.
 */
export async function notifyGuardian(env: Env, message: NotifyQueueMessage): Promise<NotifyResult> {
  if (!message.guardianEmail) {
    return { sent: false, simulated: true, error: "no guardian email" };
  }
  const { text, html, subject } = buildBody(env, message);

  if (!env.SEND_EMAIL) {
    logEvent("email.simulated", { to: message.guardianEmail, examId: message.examId, reason: "no binding" });
    return { sent: false, simulated: true, to: message.guardianEmail };
  }

  try {
    await env.SEND_EMAIL.send({
      from: (env as unknown as OptionalEmailConfig).EMAIL_FROM ?? DEFAULT_FROM,
      to: message.guardianEmail,
      subject,
      text,
      html,
    });
    logEvent("email.sent", { to: message.guardianEmail, examId: message.examId });
    return { sent: true, simulated: false, to: message.guardianEmail };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    logEvent("email.simulated", { to: message.guardianEmail, examId: message.examId, reason });
    return { sent: false, simulated: true, to: message.guardianEmail, error: reason };
  }
}

export async function enqueueGuardianNotification(
  env: Env,
  message: NotifyQueueMessage,
): Promise<{ queued: boolean }> {
  if (!env.NOTIFY_QUEUE) return { queued: false };
  await env.NOTIFY_QUEUE.send(message);
  return { queued: true };
}
