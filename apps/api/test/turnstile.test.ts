import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { verifyTurnstile } from "../src/services/delivery";

describe("Turnstile verification", () => {
  it("fails closed when no secret is configured", async () => {
    await expect(verifyTurnstile({} as Env, "untrusted-token")).resolves.toEqual({
      configured: false,
      errors: ["missing-secret"],
      verified: false,
    });
  });
});
