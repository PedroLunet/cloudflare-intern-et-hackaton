import type { Env } from "../../env";

export interface TurnstileResult {
  verified: boolean;
  configured: boolean;
  errors: string[];
}

export async function verifyTurnstile(
  env: Env,
  token: string,
  remoteIp?: string,
): Promise<TurnstileResult> {
  if (!env.TURNSTILE_SECRET) {
    return { verified: false, configured: false, errors: ["missing-secret"] };
  }

  const body = new FormData();
  body.set("secret", env.TURNSTILE_SECRET);
  body.set("response", token);
  if (remoteIp) body.set("remoteip", remoteIp);

  const response = await fetch(
    env.TURNSTILE_VERIFY_URL ?? "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body },
  );
  const result = (await response.json()) as { success?: boolean; "error-codes"?: string[] };
  return {
    verified: response.ok && result.success === true,
    configured: true,
    errors: result["error-codes"] ?? [],
  };
}
