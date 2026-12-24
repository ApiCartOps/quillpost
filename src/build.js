// Build and check a post from a spec without publishing or touching local storage (see publish.js for the spec).
// Shared by the local CLI, the local MCP server and the hosted server in hosted/quillpost.
import fs from "node:fs";
import path from "node:path";
import { STYLES, compose, validateFields, normalize, lint } from "./styles.js";

const IMAGE_EXT = new Set([".png", ".jpg", ".jpeg", ".gif"]);
const DOC_EXT = new Set([".pdf", ".ppt", ".pptx", ".doc", ".docx"]);
const VIDEO_EXT = new Set([".mp4"]);
const VISIBILITY = ["PUBLIC", "CONNECTIONS", "LOGGED_IN"];
const MB = 1024 * 1024;

export function build(spec) {
  const errors = [];
  const warnings = [];
  let text;
  if (spec.style) {
    errors.push(...validateFields(spec.style, spec));
    text = STYLES[spec.style] ? compose(spec.style, spec) : "";
  } else {
    text = spec.text ?? "";
  }
  let links = [];
  if (spec.plain) ({ text, links } = normalize(text));

  const l = lint(text);
  errors.push(...l.errors);
  const soft = l.soft;
  warnings.push(...l.warnings);

  const visibility = spec.visibility ?? "PUBLIC";
  if (!VISIBILITY.includes(visibility)) errors.push(`visibility must be one of ${VISIBILITY.join(", ")}`);

  const kinds = [spec.link && "link", spec.images?.length && "images", spec.document && "document", spec.video && "video"].filter(Boolean);
  if (kinds.length > 1) errors.push(`use only one of link, images, document or video per post (got ${kinds.join(", ")})`);

  const attachments = {};
  if (spec.link) {
    try { if (!/^https?:$/.test(new URL(spec.link.url).protocol)) throw new Error(); } catch { errors.push(`link url is not a valid http(s) URL: ${spec.link.url}`); }
    if (!spec.link.title) warnings.push("link has no title; the preview card looks better with one");
    attachments.link = spec.link;
  }
  if (spec.images?.length) {
    if (spec.images.length > 20) errors.push("at most 20 images per post");
    for (const img of spec.images) {
      if (!IMAGE_EXT.has(path.extname(img.path).toLowerCase())) errors.push(`image must be png, jpg or gif: ${img.path}`);
      else if (!fs.existsSync(img.path)) errors.push(`image not found: ${img.path}`);
      else if (fs.statSync(img.path).size > 8 * MB) errors.push(`image is over 8 MB: ${img.path}`);
      if (!img.alt) warnings.push(`no alt text for ${path.basename(img.path)}; alt text helps accessibility`);
    }
    attachments.images = spec.images;
  }
  if (spec.document) {
    const p = spec.document.path;
    if (!DOC_EXT.has(path.extname(p).toLowerCase())) errors.push(`document must be pdf, ppt(x) or doc(x): ${p}`);
    else if (!fs.existsSync(p)) errors.push(`document not found: ${p}`);
    else if (fs.statSync(p).size > 100 * MB) errors.push(`document is over 100 MB: ${p}`);
    if (!spec.document.title) warnings.push("document has no title; it is shown above the carousel");
    attachments.document = spec.document;
  }
  if (spec.video) {
    const p = spec.video.path;
    if (!VIDEO_EXT.has(path.extname(p).toLowerCase())) errors.push(`video must be an mp4: ${p}`);
    else if (!fs.existsSync(p)) errors.push(`video not found: ${p}`);
    else {
      const size = fs.statSync(p).size;
      if (size < 75 * 1024) errors.push(`video is under 75 KB, which LinkedIn rejects: ${p}`);
      else if (size > 500 * MB) errors.push(`video is over 500 MB: ${p}`);
      else if (size > 100 * MB) warnings.push(`video is ${Math.round(size / MB)} MB; the upload may take several minutes`);
    }
    if (!spec.video.title) warnings.push("video has no title; LinkedIn shows it with the video");
    attachments.video = spec.video;
  }

  const firstComment = spec.firstComment ?? (spec.linksToComment && links.length ? links.join("\n") : undefined);
  if (firstComment) {
    warnings.push("the first comment uses LinkedIn's commenting API, which is partner-only; on a self-serve app it usually fails with 403, " +
      "in which case the post still publishes and you paste the comment yourself (it is returned as commentToPaste)");
  }
  return { text, errors, soft, warnings, stats: l.stats, seeMore: l.seeMore, links, visibility, attachments, firstComment };
}

/** Request body for LinkedIn's Posts API. */
export function postBody({ author, text, visibility = "PUBLIC", content }) {
  return {
    author,
    commentary: text,
    visibility,
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    ...(content && { content }),
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false,
  };
}

export function linkContent(link) {
  return { article: { source: link.url, ...(link.title && { title: link.title }), ...(link.description && { description: link.description }) } };
}
