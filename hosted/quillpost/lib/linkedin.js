// The owner's LinkedIn connection: OAuth code flow and the few calls that need the token.
import crypto from "node:crypto";
import { settings } from "./auth.js";
import { createStore } from "./store.js";

const SCOPES = "openid profile email w_member_social";
export const STATE_COOKIE = "quillpost_state";

/** Everything the LinkedIn pages and tools need, or null while something is missing. */
export function linkedin(env = process.env, fetcher = fetch) {
  const auth = settings(env);
  const store = createStore(env, fetcher);
  const { LINKEDIN_CLIENT_ID: clientId, LINKEDIN_CLIENT_SECRET: clientSecret } = env;
  if (!auth || !store || !clientId || !clientSecret) return null;
  const base = auth.resource;
  const redirectUri = `${base}/linkedin/callback`;

  return {
    base,
    connectUrl: `${base}/linkedin/connect`,

    begin() {
      const state = crypto.randomBytes(24).toString("base64url");
      const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
      url.search = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirectUri, state, scope: SCOPES }).toString();
      // Only a signed-in owner gets this cookie, so the callback accepts only a flow that owner started.
      const cookie = `${STATE_COOKIE}=${state}; Path=${new URL(redirectUri).pathname}; Max-Age=600; HttpOnly; Secure; SameSite=Lax`;
      return { url: url.href, cookie };
    },

    async finish(code) {
      const r = await fetcher("https://www.linkedin.com/oauth/v2/accessToken", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret }),
        signal: AbortSignal.timeout(15000),
      });
      const body = await r.json();
      if (!r.ok || !body.access_token) throw new Error(`LinkedIn refused the sign-in (${r.status}).`);
      await store.set("linkedin", { accessToken: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }, body.expires_in);
      return { expiresInDays: Math.round(body.expires_in / 86400) };
    },

    async whoami() {
      const saved = await store.get("linkedin");
      if (!saved || saved.expiresAt < Date.now()) return { connected: false, connectUrl: `${base}/linkedin/connect` };
      const r = await fetcher("https://api.linkedin.com/v2/userinfo", { headers: { authorization: `Bearer ${saved.accessToken}` }, signal: AbortSignal.timeout(15000) });
      if (r.status === 401) return { connected: false, connectUrl: `${base}/linkedin/connect` };
      if (!r.ok) throw new Error(`LinkedIn API ${r.status}.`);
      const me = await r.json();
      return { connected: true, name: me.name, email: me.email, expiresAt: new Date(saved.expiresAt).toISOString() };
    },
  };
}
