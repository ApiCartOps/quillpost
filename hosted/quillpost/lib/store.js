// Encrypted key/value storage in the Redis database Vercel provisions (Upstash REST).
import crypto from "node:crypto";

/** TOKEN_KEY is 32 random bytes, base64. Returns null until the database and key are configured. */
export function createStore(env = process.env, fetcher = fetch) {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const auth = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  const key = Buffer.from(env.TOKEN_KEY ?? "", "base64");
  if (!url || !auth || key.length !== 32) return null;

  const run = async (command) => {
    const r = await fetcher(url, { method: "POST", headers: { authorization: `Bearer ${auth}` }, body: JSON.stringify(command), signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Database error (${r.status}).`);
    return (await r.json()).result;
  };
  // AES-256-GCM, with the entry's name bound in so one entry cannot be swapped for another.
  return {
    /** True only for the first caller: the database does the check and the write in one step. */
    async claim(name, ttlSeconds) {
      return (await run(["SET", `quillpost:${name}`, "1", "NX", "EX", ttlSeconds])) === "OK";
    },
    async remove(name) {
      await run(["DEL", `quillpost:${name}`]);
    },
    async set(name, value, ttlSeconds) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(name));
      const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
      await run(["SET", `quillpost:${name}`, Buffer.concat([iv, c.getAuthTag(), body]).toString("base64"), "EX", ttlSeconds]);
    },
    async get(name) {
      const raw = await run(["GET", `quillpost:${name}`]);
      if (!raw) return null;
      const b = Buffer.from(raw, "base64");
      const d = crypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12)).setAAD(Buffer.from(name)).setAuthTag(b.subarray(12, 28));
      return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8"));
    },
  };
}
