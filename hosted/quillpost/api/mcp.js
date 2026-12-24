// Hosted Quillpost, step 1: read-only tools. Nothing here holds credentials or can publish.
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { STYLES, compose } from "../shared/styles.js";
import { build } from "../shared/build.js";

const json = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });

const handler = createMcpHandler((server) => {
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

  server.registerTool(
    "quillpost_preview",
    {
      description: "Build and check a text, style or link post WITHOUT publishing: final text, stats, the 'see more' cut, warnings and errors.",
      inputSchema: z.object({
        text: z.string().max(10000).optional().describe("Full post text. Omit when using a style."),
        style: z.enum(Object.keys(STYLES)).optional().describe("Post style; see quillpost_styles."),
        hook: z.string().max(3000).optional(),
        intro: z.string().max(3000).optional(),
        items: z.array(z.string().max(3000)).max(20).optional(),
        takeaway: z.string().max(3000).optional(),
        cta: z.string().max(3000).optional(),
        tags: z.array(z.string().max(100)).max(20).optional().describe("Hashtags without the #"),
        plain: z.boolean().optional().describe("Convert markdown to LinkedIn plain text"),
        visibility: z.enum(["PUBLIC", "CONNECTIONS", "LOGGED_IN"]).default("PUBLIC"),
        link: z.object({ url: z.string(), title: z.string().optional(), description: z.string().optional() }).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async (spec) => {
      const b = build(spec);
      return json({
        published: false, text: b.text, visibility: b.visibility, stats: b.stats, seeMore: b.seeMore,
        warnings: b.warnings, errors: [...b.errors, ...b.soft], attachments: b.attachments,
      });
    },
  );
}, { serverInfo: { name: "quillpost", version: "0.1.0" } });

export default { fetch: handler };
