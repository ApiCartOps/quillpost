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
  const call = async (body) => fetch(api, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { authorization: "Bearer " + await Clerk.session.getToken(), "content-type": "application/json" } });
  const show = (p) => {
    const words = { pending: "Not published yet. Check it, then choose.", published: "Published.", discarded: "Discarded.",
      failed: "Not published: " + p.error, unknown: p.error, gone: "This post expired or does not exist." };
    $("status").textContent = words[p.status] || "Being published. Reload in a moment.";
    $("post").hidden = !p.text; $("text").textContent = p.text || "";
    $("meta").textContent = p.text ? "Visibility: " + p.visibility + " · " + p.text.length + " characters" : "";
    $("link").textContent = p.link ? "Link: " + [p.link.url, p.link.title, p.link.description].filter(Boolean).join(" · ") : "";
    $("actions").hidden = p.status !== "pending";
    $("view").hidden = !p.url; if (p.url) $("view").href = p.url;
  };
  const load = async () => { const r = await call(); if (r.ok) show(await r.json()); else $("status").textContent = r.status === 401 ? "This account is not the owner." : "Could not load the post."; };
  for (const action of ["publish", "discard"]) $(action).onclick = async () => {
    $("publish").disabled = $("discard").disabled = true; $("status").textContent = "Working…";
    const r = await call({ action }).catch(() => null);
    if (r && r.ok) show(await r.json()); else $("status").textContent = "No answer. Reload this page to see what happened before trying again.";
  };
  await load();
});`;

const BODY = `<p id="status">Loading…</p><button id="signin" hidden>Sign in</button>
<div id="post" hidden><pre id="text" style="white-space:pre-wrap;word-wrap:break-word;font:inherit;border:1px solid #ccc;padding:1rem"></pre>
<p id="meta"></p><p id="link"></p></div>
<p id="actions" hidden><button id="publish">Publish</button> <button id="discard">Discard</button></p>
<p><a id="view" hidden rel="noreferrer">View on LinkedIn</a></p>`;

export default {
  fetch: async () => {
    const config = settings();
    if (!config) return page("Not ready", "<p>Sign-in is not configured on the server yet.</p>", { status: 503 });
    return page("Approve post", BODY, { script: SCRIPT, issuer: config.issuer, publishableKey: publishableKey(config.issuer) });
  },
};
