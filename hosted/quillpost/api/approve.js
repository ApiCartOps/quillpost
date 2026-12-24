// GET: the page where the owner reads a submitted post and publishes or discards it.
import { settings } from "../lib/auth.js";
import { page, publishableKey } from "../lib/page.js";

// Everything from the post is written with textContent, never as HTML.
const SCRIPT = `
addEventListener("load", async () => {
  const $ = (id) => document.getElementById(id);
  const api = location.pathname.replace("/approve/", "/submissions/");
  await Clerk.load();
  if (!Clerk.user) { $("status").textContent = "Sign in to see this post."; $("signin").hidden = false;
    $("signin").onclick = () => Clerk.redirectToSignIn({ signInForceRedirectUrl: location.href }); return; }
  const call = async (body) => fetch(api, { method: body ? "POST" : "GET",
    body: body instanceof FormData ? body : body && JSON.stringify(body),
    headers: { authorization: "Bearer " + await Clerk.session.getToken(),
      ...(body instanceof FormData ? {} : { "content-type": "application/json" }) } });
  let file = null;
  const pick = (chosen) => {
    file = chosen;
    if ($("preview").src) URL.revokeObjectURL($("preview").src);
    $("preview").hidden = $("altrow").hidden = $("remove").hidden = !file;
    if (file) $("preview").src = URL.createObjectURL(file); else { $("preview").removeAttribute("src"); $("image").value = ""; }
  };
  $("image").onchange = () => {
    const chosen = $("image").files[0] || null;
    const bad = chosen && (chosen.size > 4 * 1024 * 1024 ? "That image is over 4 MB." : !["image/png", "image/jpeg", "image/gif"].includes(chosen.type) && "Choose a PNG, JPEG or GIF.");
    pick(bad ? null : chosen);
    $("imagenote").textContent = bad || "";
  };
  $("remove").onclick = () => pick(null);
  const show = (p) => {
    const words = { pending: "Not published yet. Check it, then choose.", published: "Published.", discarded: "Discarded.",
      failed: "Not published: " + p.error, unknown: p.error, gone: "This post expired or does not exist." };
    $("status").textContent = words[p.status] || "Being published. Reload in a moment.";
    $("post").hidden = !p.text; $("text").textContent = p.text || "";
    $("meta").textContent = p.text ? "Visibility: " + p.visibility + " · " + p.text.length + " characters" : "";
    $("link").textContent = p.link ? "Link: " + [p.link.url, p.link.title, p.link.description].filter(Boolean).join(" · ") : "";
    $("actions").hidden = p.status !== "pending";
    $("attach").hidden = p.status !== "pending" || !!p.link;
    $("view").hidden = !p.url; if (p.url) $("view").href = p.url;
  };
  const load = async () => { const r = await call(); if (r.ok) show(await r.json()); else $("status").textContent = r.status === 401 ? "This account is not the owner." : "Could not load the post."; };
  for (const action of ["publish", "discard"]) $(action).onclick = async () => {
    const controls = ["publish", "discard", "image", "alt", "remove"].map($);
    const lock = (on) => controls.forEach((c) => c.disabled = on);
    lock(true); $("status").textContent = "Working…";
    let body = { action };
    if (action === "publish" && file) {
      body = new FormData();
      body.set("action", action); body.set("image", file); body.set("alt", $("alt").value);
    }
    const r = await call(body).catch(() => null);
    if (r && r.ok) return show(await r.json());
    const refused = r && r.status === 400 && (await r.json().catch(() => ({}))).error;
    if (refused) lock(false);
    $("status").textContent = refused || "No answer. Reload this page to see what happened before trying again.";
  };
  await load();
});`;

const BODY = `<p id="status">Loading…</p><button id="signin" hidden>Sign in</button>
<div id="post" hidden><pre id="text" style="white-space:pre-wrap;word-wrap:break-word;font:inherit;border:1px solid #ccc;padding:1rem"></pre>
<p id="meta"></p><p id="link"></p>
<img id="preview" hidden alt="The image to be posted" style="max-width:100%"></div>
<div id="attach" hidden><p><label>Image (optional; PNG, JPEG or GIF up to 4 MB)<br><input id="image" type="file" accept="image/png,image/jpeg,image/gif"></label>
<button id="remove" hidden>Remove image</button> <span id="imagenote" role="alert"></span></p>
<p id="altrow" hidden><label>Describe the image for screen readers<br><input id="alt" maxlength="1000" style="width:100%"></label></p></div>
<p id="actions" hidden><button id="publish">Publish</button> <button id="discard">Discard</button></p>
<p><a id="view" hidden rel="noreferrer">View on LinkedIn</a></p>`;

export default {
  fetch: async () => {
    const config = settings();
    if (!config) return page("Not ready", "<p>Sign-in is not configured on the server yet.</p>", { status: 503 });
    return page("Approve post", BODY, { script: SCRIPT, issuer: config.issuer, publishableKey: publishableKey(config.issuer) });
  },
};
