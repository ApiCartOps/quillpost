// The approval page's data. Only the owner's browser session is accepted: an agent's MCP token is refused.
import { createSessionVerifier, settings } from "../lib/auth.js";
import { posts } from "../lib/posts.js";
import { isImage, MAX_IMAGE_BYTES } from "../lib/linkedin.js";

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
    // The page sends a form when an image is attached, JSON otherwise. The image is never stored.
    const form = request.headers.get("content-type")?.startsWith("multipart/form-data") ? await request.formData().catch(() => null) : null;
    const { action } = form ? { action: form.get("action") } : await request.json().catch(() => ({}));
    if (action !== "publish" && action !== "discard") return reply({}, 400);
    const file = form?.get("image");
    let image;
    if (action === "publish" && file) {
      // Refused before the post is claimed, so it stays pending and can be tried again.
      if (typeof file === "string" || file.size > MAX_IMAGE_BYTES) return reply({ error: "The image must be 4 MB or smaller." }, 400);
      const bytes = Buffer.from(await file.arrayBuffer());
      if (!isImage(bytes)) return reply({ error: "The image must be a PNG, JPEG or GIF." }, 400);
      if ((await p.get(id))?.link) return reply({ error: "A post can have a link or an image, not both." }, 400);
      image = { bytes, alt: String(form.get("alt") ?? "").trim().slice(0, 4000) };
    }
    return reply(await p.decide(id, action, image));
  };
}

export default { fetch: createSubmissions() };
