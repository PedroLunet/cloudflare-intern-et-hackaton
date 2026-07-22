import type { MiddlewareHandler } from "hono";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Env } from "../env";

export type ApiAppEnv = { Bindings: Env; Variables: { accessSubject: string } };

const accessKeySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export const requireAccess: MiddlewareHandler<ApiAppEnv> = async (c, next) => {
  const audience = c.env.POLICY_AUD;
  const teamDomain = c.env.TEAM_DOMAIN?.replace(/\/$/, "");
  if (!audience || !teamDomain) return c.json({ error: "Cloudflare Access is not configured" }, 503);
  const token = c.req.header("cf-access-jwt-assertion");
  if (!token) return c.json({ error: "Cloudflare Access authentication is required" }, 403);

  try {
    let keySet = accessKeySets.get(teamDomain);
    if (!keySet) {
      keySet = createRemoteJWKSet(new URL(`${teamDomain}/cdn-cgi/access/certs`));
      accessKeySets.set(teamDomain, keySet);
    }
    const { payload } = await jwtVerify(token, keySet, { audience, issuer: teamDomain });
    if (!payload.sub) return c.json({ error: "Cloudflare Access identity is invalid" }, 403);
    const identity = typeof payload.email === "string" ? payload.email.toLowerCase() : payload.sub;
    c.set("accessSubject", identity);
  } catch {
    return c.json({ error: "Cloudflare Access authentication is invalid" }, 403);
  }
  await next();
};
