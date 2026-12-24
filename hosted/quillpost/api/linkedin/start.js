// POST: a signed-in owner asks for the LinkedIn authorization address.
import { createSessionVerifier, settings } from "../../lib/auth.js";
import { linkedin } from "../../lib/linkedin.js";

export function createStart(env = process.env, keys, fetcher) {
  return async (request) => {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const config = settings(env);
    const li = linkedin(env, fetcher);
    if (!config || !li) return new Response(null, { status: 503 });
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    if (!(await createSessionVerifier(config, keys)(token))) return new Response(null, { status: 401 });
    const { url, cookie } = li.begin();
    return Response.json({ url }, { headers: { "set-cookie": cookie, "cache-control": "no-store" } });
  };
}

export default { fetch: createStart() };
