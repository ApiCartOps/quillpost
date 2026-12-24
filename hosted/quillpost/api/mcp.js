// Hosted Quillpost: tools behind owner-only sign-in. No tool can publish; only the approval page does.
import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { z } from "zod";
import { STYLES, compose } from "../shared/styles.js";
import { createVerifier, settings, METADATA_PATH } from "../lib/auth.js";
import { linkedin } from "../lib/linkedin.js";
import { registerPostTools } from "../lib/tools.js";

const json = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

const createHandler = (env, fetcher) => createMcpHandler((server) => {
  server.registerTool(
    "quillpost_whoami",
    { description: "Show the LinkedIn member this server is connected to, or the page where the owner connects it.", inputSchema: z.object({}), annotations: { readOnlyHint: true } },
    async () => {
      const li = linkedin(env, fetcher);
      return json(li ? await li.whoami() : { connected: false, reason: "LinkedIn is not configured on the server yet." });
    },
  );

  server.registerTool(
    "quillpost_styles",
    {
      description: "List post styles with what each is for, its fields, and an example. Pass id for one style's full example text.",
      inputSchema: z.object({ id: z.enum(Object.keys(STYLES)).optional() }),
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => json(id
      ? { id, ...STYLES[id], exampleText: compose(id, STYLES[id].example) }
      : Object.entries(STYLES).map(([k, s]) => ({ id: k, label: s.label, description: s.description, use: s.use, items: s.items }))),
  );

  registerPostTools(server, env, fetcher);
}, { serverInfo: { name: "quillpost", version: "0.3.0" } });

export function createApp(env = process.env, keys, fetcher) {
  const config = settings(env);
  // Fail closed: with sign-in unconfigured, serve nothing.
  if (!config) return { fetch: async () => new Response("Sign-in is not configured.", { status: 503 }) };
  return {
    fetch: withMcpAuth(createHandler(env, fetcher), createVerifier(config, keys), {
      required: true,
      resourceUrl: new URL(config.resource).origin,
      resourceMetadataPath: METADATA_PATH,
    }),
  };
}

export default createApp();
