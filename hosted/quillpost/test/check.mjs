// Offline check: real MCP requests against the handler, with test signing keys. No network and no account.
// Pass a URL to check a deployment instead: it must refuse a request that has no token.
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { generateKeyPair, SignJWT } from "jose";
import { createApp } from "../api/mcp.js";
import { createStart } from "../api/linkedin/start.js";
import { createCallback } from "../api/linkedin/callback.js";
import { createSubmissions } from "../api/submissions.js";
import approve from "../api/approve.js";
import dashboard from "../api/dashboard.js";
import { createStats } from "../api/stats.js";

const init = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) };

if (process.argv[2]) {
  const r = await fetch(process.argv[2], init);
  assert.equal(r.status, 401, `expected 401, got ${r.status}`);
  console.log(`ok  refused without a token: ${r.headers.get("www-authenticate")}`);
  process.exit(0);
}

const TOOLS = ["quillpost_draft_delete", "quillpost_draft_get", "quillpost_draft_list", "quillpost_draft_save", "quillpost_history",
  "quillpost_preview", "quillpost_stats", "quillpost_stats_record", "quillpost_styles", "quillpost_submission_status", "quillpost_submit", "quillpost_whoami"];
const env = { CLERK_ISSUER: "https://issuer.test", OWNER_USER_ID: "user_owner", PUBLIC_URL: "https://mcp.test/quillpost" };
const { publicKey, privateKey } = await generateKeyPair("RS256");
const app = createApp(env, publicKey);
const sign = ({ iss = env.CLERK_ISSUER, sub = env.OWNER_USER_ID, aud = env.PUBLIC_URL, exp = "5m", key = privateKey } = {}) => {
  const t = new SignJWT({}).setProtectedHeader({ alg: "RS256" }).setIssuer(iss).setSubject(sub).setExpirationTime(exp);
  return (aud ? t.setAudience(aud) : t).sign(key);
};
const send = async (token) => app.fetch(new Request(env.PUBLIC_URL, {
  ...init, headers: { ...init.headers, ...(token && { authorization: `Bearer ${token}` }) },
}));

const refused = {
  "no token": undefined,
  "not a token": "nonsense",
  "another user": await sign({ sub: "user_other" }),
  "another server's token": await sign({ aud: "https://mcp.test/other" }),
  "session token without audience": await sign({ aud: null }),
  "another issuer": await sign({ iss: "https://evil.test" }),
  "expired": await sign({ exp: Math.floor(Date.now() / 1000) - 60 }),
  "wrong key": await sign({ key: (await generateKeyPair("RS256")).privateKey }),
};
for (const [why, token] of Object.entries(refused)) assert.equal((await send(token)).status, 401, why);
assert.match((await send()).headers.get("www-authenticate"), /https:\/\/mcp\.test\/\.well-known\/oauth-protected-resource\/quillpost/);
assert.equal((await createApp({}).fetch(new Request(env.PUBLIC_URL, init))).status, 503);
console.log(`ok  ${Object.keys(refused).length} bad requests refused; unconfigured server serves nothing`);

const token = await sign();
const client = new Client({ name: "check", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(env.PUBLIC_URL), {
  fetch: (input, options) => app.fetch(new Request(input, options)),
  requestInit: { headers: { authorization: `Bearer ${token}` } },
}));
assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), TOOLS);
const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
assert.ok((await call("quillpost_styles", {})).length >= 7);
const p = await call("quillpost_preview", { text: "Hello from the hosted server." });
assert.equal(p.published, false);
assert.deepEqual(p.errors, []);
await client.close();
console.log("ok  the owner can list and call the tools");

// The approval page's script is built from a string, so make sure the browser can parse it.
process.env.CLERK_ISSUER = env.CLERK_ISSUER;
process.env.OWNER_USER_ID = env.OWNER_USER_ID;
process.env.PUBLIC_URL = env.PUBLIC_URL;
for (const view of [approve, dashboard]) {
  const html = await (await view.fetch()).text();
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter(Boolean);
  assert.equal(scripts.length, 1);
  new Function(scripts[0]);
}
console.log("ok  the approval and dashboard page scripts parse");

// LinkedIn connection against a fake LinkedIn and a fake database.
const db = new Map();
const sent = [];
const uploads = [];
let linkedInAnswer = 201;
const fake = async (url, options = {}) => {
  if (url === "https://db.test") {
    const [cmd, k, v, flag] = JSON.parse(options.body);
    if (cmd === "GET") return Response.json({ result: db.get(k) ?? null });
    if (cmd === "DEL") { db.delete(k); return Response.json({ result: 1 }); }
    if (flag === "NX" && db.has(k)) return Response.json({ result: null });
    db.set(k, v);
    return Response.json({ result: "OK" });
  }
  if (url.endsWith("/oauth/v2/accessToken")) {
    return options.body.get("code") === "good"
      ? Response.json({ access_token: "li-secret-token", expires_in: 5184000 })
      : Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  assert.equal(options.headers.authorization, "Bearer li-secret-token");
  if (url.endsWith("/rest/images?action=initializeUpload")) return Response.json({ value: { uploadUrl: "https://upload.test/1", image: "urn:li:image:1" } });
  if (url === "https://upload.test/1") {
    uploads.push(options.body);
    return new Response(null, { status: 201 });
  }
  if (url.endsWith("/rest/posts")) {
    sent.push(JSON.parse(options.body));
    return new Response(null, { status: linkedInAnswer, headers: { "x-restli-id": `urn:li:share:${sent.length}` } });
  }
  return Response.json({ sub: "abc", name: "Test Member", email: "member@example.test" });
};
const full = { ...env, LINKEDIN_CLIENT_ID: "cid", LINKEDIN_CLIENT_SECRET: "csecret", KV_REST_API_URL: "https://db.test", KV_REST_API_TOKEN: "t",
  TOKEN_KEY: Buffer.alloc(32, 7).toString("base64") };
const start = createStart(full, publicKey, fake);
const session = ({ sub = env.OWNER_USER_ID, azp = "https://mcp.test", aud } = {}) => {
  const t = new SignJWT({ sid: "sess_1", azp }).setProtectedHeader({ alg: "RS256" }).setIssuer(env.CLERK_ISSUER).setSubject(sub).setExpirationTime("1m");
  return (aud ? t.setAudience(aud) : t).sign(privateKey);
};
const begin = async (tok) => start(new Request(`${env.PUBLIC_URL}/linkedin/start`, { method: "POST", headers: tok ? { authorization: `Bearer ${tok}` } : {} }));
for (const bad of [undefined, await session({ sub: "user_other" }), await session({ azp: "https://evil.test" }), await session({ aud: env.PUBLIC_URL }), await sign()]) {
  assert.equal((await begin(bad)).status, 401);
}
const started = await begin(await session());
assert.equal(started.status, 200);
const state = new URL((await started.json()).url).searchParams.get("state");
const cookie = started.headers.get("set-cookie").split(";")[0];
assert.equal((await send(await session())).status, 401, "a browser session is not an MCP token");

const callback = createCallback(full, fake);
const back = (query, headers = { cookie }) => callback(new Request(`${env.PUBLIC_URL}/linkedin/callback?${query}`, { headers }));
assert.equal((await back(`code=good&state=${state}`, {})).status, 400, "no cookie");
assert.equal((await back("code=good&state=forged")).status, 400, "forged state");
assert.equal((await back(`code=bad&state=${state}`)).status, 400, "refused code");
assert.equal(db.size, 0);
assert.equal((await back(`code=good&state=${state}`)).status, 200);
assert.ok(!Buffer.from(db.get("quillpost:linkedin"), "base64").includes("li-secret-token"), "token is stored encrypted");

const owner = createApp(full, publicKey, fake);
const c2 = new Client({ name: "check", version: "1.0.0" });
await c2.connect(new StreamableHTTPClientTransport(new URL(env.PUBLIC_URL), {
  fetch: (input, options) => owner.fetch(new Request(input, options)),
  requestInit: { headers: { authorization: `Bearer ${await sign()}` } },
}));
const who = (await c2.callTool({ name: "quillpost_whoami", arguments: {} })).content[0].text;
assert.equal(JSON.parse(who).name, "Test Member");
assert.ok(!who.includes("li-secret-token"));

// Submitting never publishes; only the owner's browser session can.
const tool = async (name, args) => JSON.parse((await c2.callTool({ name, arguments: args })).content[0].text);
const submit = () => tool("quillpost_submit", { text: "A post to approve.", visibility: "CONNECTIONS" });
const first = await submit();
assert.equal(first.submitted, true);
assert.equal(first.approveUrl, `${env.PUBLIC_URL}/approve/${first.id}`);
assert.equal((await tool("quillpost_submit", { text: "**markdown**" })).submitted, false);
const submissions = createSubmissions(full, publicKey, fake);
const decide = async (id, action, tok) => submissions(new Request(`https://mcp.test/api/submissions?id=${id}`, {
  method: action ? "POST" : "GET", body: action && JSON.stringify({ action }), headers: tok ? { authorization: `Bearer ${tok}` } : {},
}));
for (const bad of [undefined, await sign(), await session({ sub: "user_other" }), await session({ azp: "https://evil.test" })]) {
  assert.equal((await decide(first.id, "publish", bad)).status, 401);
}
assert.equal((await (await decide(first.id, null, await session())).json()).text, "A post to approve.");
assert.equal(sent.length, 0, "nothing is published before the button");

const owner1 = await session();
await Promise.all([decide(first.id, "publish", owner1), decide(first.id, "publish", owner1), decide(first.id, "publish", owner1)]);
await decide(first.id, "publish", owner1);
assert.equal(sent.length, 1, "several presses make one post");
assert.equal(sent[0].commentary, "A post to approve.");
assert.equal(sent[0].visibility, "CONNECTIONS");
assert.equal((await tool("quillpost_submission_status", { id: first.id })).status, "published");
assert.equal((await tool("quillpost_history", {})).length, 1);

const dropped = await submit();
await decide(dropped.id, "discard", owner1);
await decide(dropped.id, "publish", owner1);
assert.equal(sent.length, 1, "a discarded post cannot be published");

for (const [answer, status] of [[422, "failed"], [500, "unknown"]]) {
  linkedInAnswer = answer;
  const p = await submit();
  assert.equal((await (await decide(p.id, "publish", owner1)).json()).status, status);
  const before = sent.length;
  await decide(p.id, "publish", owner1);
  assert.equal(sent.length, before, "a failed publish is never retried");
}

linkedInAnswer = 201;
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const attach = async (id, bytes, tok = owner1) => {
  const body = new FormData();
  body.set("action", "publish");
  body.set("alt", " A card. ");
  body.set("image", new Blob([bytes]), "card.png");
  return submissions(new Request(`https://mcp.test/api/submissions?id=${id}`, { method: "POST", body, headers: { authorization: `Bearer ${tok}` } }));
};
const pictured = await submit();
const count = sent.length;
assert.equal((await attach(pictured.id, png, await sign())).status, 401);
assert.equal((await attach(pictured.id, Buffer.from("<svg/>"))).status, 400, "not an image");
assert.equal((await attach(pictured.id, Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]))).status, 400, "too big");
const linked = await tool("quillpost_submit", { text: "With a link.", link: { url: "https://example.test", title: "T" } });
assert.equal((await attach(linked.id, png)).status, 400, "link and image");
assert.equal(sent.length, count);
assert.equal(uploads.length, 0);
assert.equal((await (await attach(pictured.id, png)).json()).status, "published", "a refused image leaves the post pending");
assert.deepEqual(uploads[0], png);
assert.deepEqual(sent.at(-1).content, { media: { id: "urn:li:image:1", altText: "A card." } });
console.log("ok  an image attached on the approval page is uploaded and posted; bad images are refused");

// The dashboard: numbers are recorded for published posts only, by the owner only.
const stats = createStats(full, publicKey, fake);
const board = async (body, tok = owner1) => stats(new Request("https://mcp.test/api/stats", {
  method: body ? "POST" : "GET", body: body && JSON.stringify(body), headers: tok ? { authorization: `Bearer ${tok}` } : {},
}));
for (const bad of [null, await sign(), await session({ sub: "user_other" })]) assert.equal((await board(undefined, bad)).status, 401);
for (const bad of [{ id: dropped.id, impressions: 1 }, { id: first.id }, { id: first.id, impressions: -1 }, { id: first.id, impressions: "9" }]) {
  assert.equal((await board(bad)).status, 400);
}
await board({ id: first.id, impressions: 200, reactions: 7, comments: 2 });
const after = await (await board({ id: first.id, reposts: 1 })).json();
const row = after.posts.find((post) => post.id === first.id);
assert.deepEqual([row.stats.impressions, row.stats.reposts, row.engagementRate], [200, 1, 0.05]);
assert.deepEqual([after.totals.tracked, after.totals.impressions, after.totals.engagementRate], [1, 200, 0.05]);
await tool("quillpost_stats_record", { id: first.id, impressions: 400 });
const seen = await tool("quillpost_stats", {});
assert.equal(seen.dashboardUrl, `${env.PUBLIC_URL}/dashboard`);
assert.equal(seen.totals.engagementRate, 0.025);
console.log("ok  the dashboard records numbers for published posts, for the owner only");

const { id: draft } = await tool("quillpost_draft_save", { text: "Draft." });
assert.equal((await tool("quillpost_draft_get", { id: draft })).built.text, "Draft.");
await tool("quillpost_draft_delete", { id: draft });
assert.deepEqual(await tool("quillpost_draft_list", {}), []);
await c2.close();
console.log("ok  only the Publish button posts, once; discard, failures and drafts behave");
console.log("ok  only the owner can connect LinkedIn; the token is stored encrypted and never returned");
