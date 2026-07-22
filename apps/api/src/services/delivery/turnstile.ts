import type { Env } from "../../env";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5000;

export interface TurnstileResult {
  verified: boolean;
  configured: boolean;
  errors: string[];
}

interface SiteVerifyResponse {
  success?: boolean;
  "error-codes"?: string[];
}

/**
 * Verify a Cloudflare Turnstile token server-side (used by the /results portal).
 * When no secret is configured we allow the request through in dev mode
 * (configured:false) so the demo works before Turnstile is wired up.
 */
export async function verifyTurnstile(
  env: Env,
  token: string,
  remoteIp?: string,
): Promise<TurnstileResult> {
  if (!env.TURNSTILE_SECRET) {
    return { verified: false, configured: false, errors: ["missing-secret"] };
  }
  if (!token) {
    return { verified: false, configured: true, errors: ["missing-input-response"] };
  }

  const body = new FormData();
  body.set("secret", env.TURNSTILE_SECRET);
  body.set("response", token);
  if (remoteIp) body.set("remoteip", remoteIp);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(env.TURNSTILE_VERIFY_URL ?? VERIFY_URL, {
      method: "POST",
      body,
      signal: controller.signal,
    });
    const result = (await response.json().catch(() => ({}))) as SiteVerifyResponse;
    return {
      verified: response.ok && result.success === true,
      configured: true,
      errors: result["error-codes"] ?? [],
    };
  } catch (error) {
    return {
      verified: false,
      configured: true,
      errors: [error instanceof Error ? error.name : "verification-failed"],
    };
  } finally {
    clearTimeout(timer);
  }
}
