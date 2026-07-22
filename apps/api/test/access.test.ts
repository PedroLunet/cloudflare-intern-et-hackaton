import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { Env } from "../src/env";
import { requireAccess, type ApiAppEnv } from "../src/services/access";

function createApp() {
  const app = new Hono<ApiAppEnv>();
  app.use("*", requireAccess);
  app.get("/", (c) => c.json({ subject: c.get("accessSubject") }));
  return app;
}

describe("privileged route authentication", () => {
  it("fails closed when Cloudflare Access is not configured", async () => {
    const response = await createApp().request("/", {}, {} as Env);
    expect(response.status).toBe(503);
  });

  it("rejects a request without an Access JWT", async () => {
    const response = await createApp().request("/", {}, {
      POLICY_AUD: "test-audience",
      TEAM_DOMAIN: "https://example.cloudflareaccess.com",
    } as Env);
    expect(response.status).toBe(403);
  });
});
