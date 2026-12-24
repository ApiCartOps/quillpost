// Offline check: call the handler with real MCP requests, no network and no account.
import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import app from "../api/mcp.js";

const url = process.argv[2];
const transport = new StreamableHTTPClientTransport(new URL(url ?? "http://localhost/api/mcp"),
  url ? {} : { fetch: (input, init) => app.fetch(new Request(input, init)) });
const client = new Client({ name: "check", version: "1.0.0" });
await client.connect(transport);

assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), ["quillpost_preview", "quillpost_styles"]);
const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
assert.ok((await call("quillpost_styles", {})).length >= 7);
const p = await call("quillpost_preview", { text: "Hello from the hosted server." });
assert.equal(p.published, false);
assert.equal(p.text, "Hello from the hosted server.");
assert.deepEqual(p.errors, []);
await client.close();
console.log(`ok  2 tools listed and called${url ? ` at ${url}` : ""}`);
