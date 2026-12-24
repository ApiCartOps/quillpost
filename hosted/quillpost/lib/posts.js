// Drafts, posts waiting for approval, and history. Everything is stored encrypted.
import crypto from "node:crypto";
import { settings } from "./auth.js";
import { createStore } from "./store.js";
import { linkedin } from "./linkedin.js";
import { build } from "../shared/build.js";

const DAY = 86400;
const PENDING_TTL = DAY;
const KEEP_TTL = 30 * DAY;
const LONG_TTL = 365 * DAY;
export const ID = /^[A-Za-z0-9_-]{16,32}$/;
export const METRICS = ["impressions", "reactions", "comments", "reposts"];

/** Reactions, comments and reposts per impression, or null without impressions. */
const engagement = (s) => (s?.impressions ? ((s.reactions ?? 0) + (s.comments ?? 0) + (s.reposts ?? 0)) / s.impressions : null);

export function posts(env = process.env, fetcher = fetch) {
  const config = settings(env);
  const store = createStore(env, fetcher);
  if (!config || !store) return null;
  const list = async (name) => (await store.get(name)) ?? [];
  const save = (post, ttl) => store.set(`post:${post.id}`, post, ttl);
  const get = async (id) => (ID.test(id ?? "") ? store.get(`post:${id}`) : null);

  return {
    get,

    async submit(spec) {
      const b = build(spec);
      const errors = [...b.errors, ...b.soft];
      if (errors.length) return { submitted: false, errors };
      const id = crypto.randomBytes(16).toString("base64url");
      // What is stored here is exactly what gets shown and published; it is never rebuilt or edited.
      await save({ id, status: "pending", text: b.text, visibility: b.visibility, link: b.attachments.link ?? null,
        expiresAt: Date.now() + PENDING_TTL * 1000 }, PENDING_TTL);
      return { submitted: true, published: false, id, approveUrl: `${config.resource}/approve/${id}`, warnings: b.warnings,
        next: "Give the user this link. Only they can publish, by checking the post there and pressing Publish." };
    },

    /** Publish or discard, once. Whoever claims the post first decides what happens to it. */
    async decide(id, action, image) {
      const post = await get(id);
      if (!post) return { status: "gone" };
      if (post.status !== "pending" || !(await store.claim(`claim:${id}`, KEEP_TTL))) return await get(id);
      if (action === "discard") {
        const done = { ...post, status: "discarded" };
        await save(done, KEEP_TTL);
        return done;
      }
      let done;
      try {
        const li = linkedin(env, fetcher);
        if (!li) throw Object.assign(new Error("LinkedIn is not configured."), { certain: true });
        done = { ...post, status: "published", publishedAt: new Date().toISOString(), ...(image && { image: { alt: image.alt } }), ...(await li.publish(post, image)) };
      } catch (e) {
        // Never retried: if LinkedIn may have received it, a second try could post it twice.
        done = e.certain
          ? { ...post, status: "failed", error: e.message }
          : { ...post, status: "unknown", error: "LinkedIn did not confirm. Check your profile before submitting it again." };
      }
      await save(done, KEEP_TTL);
      if (done.status === "published") {
        const row = { id, urn: done.urn, url: done.url, visibility: done.visibility, publishedAt: done.publishedAt, preview: done.text.replace(/\s+/g, " ").slice(0, 100) };
        await store.set("history", [row, ...(await list("history"))].slice(0, 100), LONG_TTL).catch(() => {});
      }
      return done;
    },

    history: () => list("history"),
    dashboardUrl: `${config.resource}/dashboard`,

    /** Published posts with the latest numbers recorded for each, and their sums. */
    async tracked() {
      const [rows, stats] = await Promise.all([list("history"), store.get("stats")]);
      const all = rows.map((row) => {
        const latest = stats?.[row.id]?.at(-1) ?? null;
        return { ...row, stats: latest, engagementRate: engagement(latest) };
      });
      const counted = all.filter((post) => post.stats);
      const totals = { tracked: counted.length };
      for (const m of METRICS) totals[m] = counted.reduce((sum, post) => sum + (post.stats[m] ?? 0), 0);
      // Only posts with impressions count towards the overall rate.
      const seen = counted.filter((post) => post.stats.impressions);
      const views = seen.reduce((sum, post) => sum + post.stats.impressions, 0);
      totals.engagementRate = views ? seen.reduce((sum, post) => sum + post.engagementRate * post.stats.impressions, 0) / views : null;
      return { posts: all, totals };
    },

    /** Keep a dated snapshot of a post's numbers. Returns what is wrong, or null once saved. */
    async record(id, numbers = {}) {
      if (!(await list("history")).some((row) => row.id === id)) return "No published post with that id.";
      const given = METRICS.filter((m) => numbers[m] != null);
      if (!given.length) return "Enter at least one number.";
      if (given.some((m) => !Number.isInteger(numbers[m]) || numbers[m] < 0 || numbers[m] > 1e9)) return "Numbers must be whole and not negative.";
      const stats = (await store.get("stats")) ?? {};
      const before = stats[id]?.at(-1);
      const snapshot = { at: new Date().toISOString() };
      // A number that is left out keeps its last recorded value.
      for (const m of METRICS) snapshot[m] = numbers[m] ?? before?.[m] ?? null;
      stats[id] = [...(stats[id] ?? []), snapshot].slice(-30);
      await store.set("stats", stats, LONG_TTL);
      return null;
    },
    drafts: () => list("drafts"),
    async saveDraft(spec) {
      const draft = { id: crypto.randomBytes(3).toString("hex"), createdAt: new Date().toISOString(), spec };
      await store.set("drafts", [draft, ...(await list("drafts"))].slice(0, 50), LONG_TTL);
      return draft;
    },
    async deleteDraft(id) {
      const all = await list("drafts");
      if (!all.some((d) => d.id === id)) return false;
      await store.set("drafts", all.filter((d) => d.id !== id), LONG_TTL);
      return true;
    },
  };
}
