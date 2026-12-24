// Offline check: real MCP requests against the handler, with test signing keys. No network and no account.
// Pass a URL to check a deployment instead: it must refuse a request that has no token.
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { generateKeyPair, SignJWT } from "jose";
import { createApp } from "../api/mcp.js";

const init = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) };

if (process.argv[2]) {
  const r = await fetch(process.argv[2], init);
  assert.equal(r.status, 401, `expected 401, got ${r.status}`);
  console.log(`ok  refused without a token: ${r.headers.get("www-authenticate")}`);
  process.exit(0);
}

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
assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), ["quillpost_preview", "quillpost_styles"]);
const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
assert.ok((await call("quillpost_styles", {})).length >= 7);
const p = await call("quillpost_preview", { text: "Hello from the hosted server." });
assert.equal(p.published, false);
assert.deepEqual(p.errors, []);
await client.close();
console.log("ok  the owner can list and call both tools");
