// The owner's LinkedIn connection: OAuth code flow and the few calls that need the token.
import crypto from "node:crypto";
import { settings } from "./auth.js";
import { createStore } from "./store.js";
import { postBody, linkContent } from "../shared/build.js";

const SCOPES = "openid profile email w_member_social";
export const STATE_COOKIE = "quillpost_state";
/** Vercel refuses request bodies over about 4.5 MB, so the image has to stay under that. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** True for PNG, JPEG and GIF, judged by the file's first bytes and not by its name. */
export const isImage = (b) => [[0x89, 0x50, 0x4e, 0x47], [0xff, 0xd8, 0xff], [0x47, 0x49, 0x46, 0x38]]
  .some((magic) => magic.every((byte, i) => b[i] === byte));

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

    /** Publish one post. The error says whether it is certain that nothing was posted. */
    async publish({ text, visibility, link }, image) {
      const saved = await store.get("linkedin");
      const notSent = (message) => Object.assign(new Error(message), { certain: true });
      if (!saved || saved.expiresAt < Date.now()) throw notSent("LinkedIn is not connected.");
      const authorization = `Bearer ${saved.accessToken}`;
      const me = await fetcher("https://api.linkedin.com/v2/userinfo", { headers: { authorization }, signal: AbortSignal.timeout(15000) })
        .catch(() => { throw notSent("Could not reach LinkedIn."); });
      if (!me.ok) throw notSent(`LinkedIn refused the connection (${me.status}).`);
      const { sub } = await me.json();
      const author = `urn:li:person:${sub}`;
      const headers = { authorization, "content-type": "application/json", "LinkedIn-Version": env.LINKEDIN_API_VERSION ?? "202609", "X-Restli-Protocol-Version": "2.0.0" };
      let content = link && linkContent(link);
      if (image) {
        // Uploading creates no post, so a failure here means for certain that nothing was posted.
        const failed = () => { throw notSent("LinkedIn did not accept the image."); };
        const init = await fetcher("https://api.linkedin.com/rest/images?action=initializeUpload", {
          method: "POST", headers, body: JSON.stringify({ initializeUploadRequest: { owner: author } }), signal: AbortSignal.timeout(15000),
        }).catch(failed);
        if (!init.ok) failed();
        const { value } = await init.json().catch(failed);
        const up = await fetcher(value.uploadUrl, { method: "PUT", headers: { authorization }, body: image.bytes, signal: AbortSignal.timeout(30000) }).catch(failed);
        if (!up.ok) failed();
        content = { media: { id: value.image, altText: image.alt } };
      }
      const r = await fetcher("https://api.linkedin.com/rest/posts", {
        method: "POST",
        headers,
        body: JSON.stringify(postBody({ author, text, visibility, content })),
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw Object.assign(new Error(`LinkedIn API ${r.status}.`), { certain: r.status >= 400 && r.status < 500 });
      const urn = r.headers.get("x-restli-id");
      return { urn, url: `https://www.linkedin.com/feed/update/${urn}/` };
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
