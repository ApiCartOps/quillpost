// GET: LinkedIn sends the owner back here with a one-time code.
import crypto from "node:crypto";
import { linkedin, STATE_COOKIE } from "../../lib/linkedin.js";
import { page } from "../../lib/page.js";

const same = (a, b) => !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function createCallback(env = process.env, fetcher) {
  return async (request) => {
    const li = linkedin(env, fetcher);
    if (!li) return page("Not ready", "<p>LinkedIn is not configured on the server yet.</p>", { status: 503 });
    const query = new URL(request.url, li.base).searchParams;
    const state = request.headers.get("cookie")?.match(new RegExp(`(?:^|; )${STATE_COOKIE}=([^;]+)`))?.[1];
    const clear = { "set-cookie": `${STATE_COOKIE}=; Path=${new URL(li.base).pathname}/linkedin/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax` };
    const fail = (why) => page("Not connected", `<p>${why}</p><p><a href="${li.connectUrl}">Try again</a></p>`, { status: 400, headers: clear });
    if (!same(state, query.get("state"))) return fail("This sign-in was not started here, or it expired.");
    if (!query.get("code")) return fail("LinkedIn did not grant access.");
    try {
      const { expiresInDays } = await li.finish(query.get("code"));
      return page("LinkedIn connected", `<p>Connected for ${Number(expiresInDays)} days. You can close this tab.</p>`, { headers: clear });
    } catch {
      return fail("LinkedIn refused the sign-in, or it could not be saved.");
    }
  };
}

export default { fetch: createCallback() };
