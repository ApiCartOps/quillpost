// Build, check and publish a post from a "spec" (shared by the CLI and the MCP server).
//
// spec = {
//   text | (style + hook, intro, items[], takeaway, cta, tags[]),
//   plain, visibility, firstComment, linksToComment, force,
//   link: { url, title, description } | images: [{ path, alt }] | document: { path, title } | video: { path, title }
// }
import fs from "node:fs";
import path from "node:path";
import { build } from "./build.js";
import * as api from "./api.js";
import { history, queue } from "./store.js";

export { build };

async function buildContent(a, notes) {
  if (a.link) return { article: { source: a.link.url, ...(a.link.title && { title: a.link.title }), ...(a.link.description && { description: a.link.description }) } };
  if (a.images?.length) {
    const ids = [];
    for (const img of a.images) ids.push({ id: await api.uploadImage(img.path), altText: img.alt ?? "" });
    return ids.length === 1 ? { media: ids[0] } : { multiImage: { images: ids } };
  }
  if (a.document) return { media: { title: a.document.title ?? path.basename(a.document.path), id: await api.uploadDocument(a.document.path) } };
  if (a.video) {
    const { urn, status } = await api.uploadVideo(a.video.path);
    if (status !== "AVAILABLE") notes.push(`LinkedIn was still processing the video (${status}) when the post was published; it may take a few minutes to play`);
    return { media: { title: a.video.title ?? path.basename(a.video.path), id: urn } };
  }
  return undefined;
}

export async function publish(spec, { dryRun = false } = {}) {
  const b = build(spec);
  const preview = {
    text: b.text, visibility: b.visibility, stats: b.stats, seeMore: b.seeMore,
    warnings: b.warnings, errors: [...b.errors, ...b.soft], attachments: b.attachments, firstComment: b.firstComment,
  };
  // Hard errors always block. Soft (markdown) errors block unless the caller forces.
  const blocking = [...b.errors, ...(spec.force ? [] : b.soft)];
  if (blocking.length) throw new Error(`Not published:\n- ${blocking.join("\n- ")}`);
  if (dryRun) return { published: false, ...preview };

  const notes = [];
  const content = await buildContent(b.attachments, notes);
  const { urn } = await api.createPost({ text: b.text, visibility: b.visibility, content });
  const row = history.add({ urn, url: api.postUrl(urn), visibility: b.visibility, preview: b.text.replace(/\s+/g, " ").slice(0, 100) });
  const result = { published: true, id: row.id, urn, url: row.url, warnings: [...b.warnings, ...notes] };
  if (b.firstComment) {
    try { result.comment = await api.comment(urn, b.firstComment); }
    catch (e) {
      // The post is live; never fail the publish over its comment. Hand the text back so nothing is lost.
      result.commentError = e.message;
      result.commentToPaste = b.firstComment;
    }
  }
  return result;
}

/** Publish every queued post whose time has come. Failed items stay in the queue marked "failed". */
export async function runDue(now = Date.now()) {
  const done = [];
  for (const item of queue.list()) {
    if (item.status !== "pending" || new Date(item.at).getTime() > now) continue;
    try {
      const r = await publish(item.spec);
      queue.update(item.id, { status: "published", result: { urn: r.urn, url: r.url, commentToPaste: r.commentToPaste } });
      done.push({ id: item.id, status: "published", url: r.url, ...(r.commentToPaste && { commentToPaste: r.commentToPaste }) });
    } catch (e) {
      queue.update(item.id, { status: "failed", error: e.message });
      done.push({ id: item.id, status: "failed", error: e.message });
    }
  }
  return done;
}
