// GET: the owner's dashboard of published posts and the numbers recorded for them.
import { settings } from "../lib/auth.js";
import { page, publishableKey } from "../lib/page.js";

// Everything from a post is written with textContent, never as HTML.
const SCRIPT = `
addEventListener("load", async () => {
  const $ = (id) => document.getElementById(id);
  const api = location.pathname.replace("dashboard", "stats");
  const FIELDS = ["impressions", "reactions", "comments", "reposts"];
  await Clerk.load();
  if (!Clerk.user) { $("status").textContent = "Sign in to see your posts."; $("signin").hidden = false;
    $("signin").onclick = () => Clerk.redirectToSignIn({ signInForceRedirectUrl: location.href }); return; }
  const call = async (body) => fetch(api, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { authorization: "Bearer " + await Clerk.session.getToken(), "content-type": "application/json" } });
  const make = (tag, text, parent) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (parent) parent.append(e); return e; };
  const percent = (rate) => rate == null ? "" : (rate * 100).toFixed(1) + "%";
  const show = (data) => {
    const t = data.totals;
    $("status").textContent = data.posts.length ? "" : "Nothing has been published through this server yet.";
    $("totals").textContent = data.posts.length ? data.posts.length + " posts, " + t.tracked + " with numbers. " +
      FIELDS.map((f) => t[f] + " " + f).join(", ") + (t.engagementRate == null ? "" : ". Engagement " + percent(t.engagementRate)) : "";
    $("board").hidden = !data.posts.length;
    $("rows").textContent = "";
    const most = Math.max(1, ...data.posts.map((p) => (p.stats && p.stats.impressions) || 0));
    for (const p of data.posts) {
      const row = make("tr", null, $("rows"));
      const first = make("td", null, row);
      const link = make("a", p.preview, first); link.href = p.url; link.target = "_blank"; link.rel = "noreferrer";
      make("div", new Date(p.publishedAt).toLocaleDateString() + " · " + p.visibility, first).style.color = "#666";
      const bar = make("div", null, first);
      bar.style.cssText = "height:6px;background:#0a66c2;width:" + 100 * ((p.stats && p.stats.impressions) || 0) / most + "%";
      const inputs = FIELDS.map((f) => {
        const input = make("input", null, make("td", null, row));
        input.type = "number"; input.min = "0"; input.step = "1"; input.style.width = "5.5rem"; input.setAttribute("aria-label", f);
        input.value = p.stats && p.stats[f] != null ? p.stats[f] : "";
        return input;
      });
      make("td", percent(p.engagementRate), row);
      const save = make("button", "Save", make("td", null, row));
      save.onclick = async () => {
        const body = { id: p.id };
        FIELDS.forEach((f, i) => { if (inputs[i].value !== "") body[f] = Number(inputs[i].value); });
        save.disabled = true;
        const r = await call(body).catch(() => null);
        if (r && r.ok) return show(await r.json());
        save.disabled = false;
        $("status").textContent = (r && (await r.json().catch(() => ({}))).error) || "Could not save.";
      };
    }
  };
  const r = await call();
  if (r.ok) show(await r.json()); else $("status").textContent = r.status === 401 ? "This account is not the owner." : "Could not load your posts.";
});`;

const BODY = `<p id="status">Loading…</p><button id="signin" hidden>Sign in</button><p id="totals"></p>
<div id="board" hidden style="overflow-x:auto"><table cellpadding="6" style="border-collapse:collapse;width:100%">
<thead><tr><th align="left">Post</th><th>Impressions</th><th>Reactions</th><th>Comments</th><th>Reposts</th><th>Engagement</th><th></th></tr></thead>
<tbody id="rows"></tbody></table>
<p>LinkedIn does not let this app read statistics. Copy the numbers from each post on LinkedIn.</p></div>`;

export default {
  fetch: async () => {
    const config = settings();
    if (!config) return page("Not ready", "<p>Sign-in is not configured on the server yet.</p>", { status: 503 });
    return page("Post dashboard", BODY, { script: SCRIPT, width: "64rem", issuer: config.issuer, publishableKey: publishableKey(config.issuer) });
  },
};
