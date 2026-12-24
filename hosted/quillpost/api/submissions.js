// The approval page's data. Only the owner's browser session is accepted: an agent's MCP token is refused.
import { createSessionVerifier, settings } from "../lib/auth.js";
import { posts } from "../lib/posts.js";

const reply = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export function createSubmissions(env = process.env, keys, fetcher) {
  return async (request) => {
    const config = settings(env);
    const p = posts(env, fetcher);
    if (!config || !p) return reply({}, 503);
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    if (!(await createSessionVerifier(config, keys)(token))) return reply({}, 401);
    const id = new URL(request.url, config.resource).searchParams.get("id");
    if (request.method === "GET") return reply((await p.get(id)) ?? { status: "gone" });
    if (request.method !== "POST") return reply({}, 405);
    const { action } = await request.json().catch(() => ({}));
    if (action !== "publish" && action !== "discard") return reply({}, 400);
    return reply(await p.decide(id, action));
  };
}

export default { fetch: createSubmissions() };
