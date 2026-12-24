// The dashboard's data. Only the owner's browser session is accepted.
import { createSessionVerifier, settings } from "../lib/auth.js";
import { posts } from "../lib/posts.js";

const reply = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export function createStats(env = process.env, keys, fetcher) {
  return async (request) => {
    const config = settings(env);
    const p = posts(env, fetcher);
    if (!config || !p) return reply({}, 503);
    const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    if (!(await createSessionVerifier(config, keys)(token))) return reply({}, 401);
    if (request.method === "GET") return reply(await p.tracked());
    if (request.method !== "POST") return reply({}, 405);
    const { id, ...numbers } = (await request.json().catch(() => null)) ?? {};
    const error = await p.record(id, numbers);
    return error ? reply({ error }, 400) : reply(await p.tracked());
  };
}

export default { fetch: createStats() };
